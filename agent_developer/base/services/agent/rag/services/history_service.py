import logging
from django.conf import settings
from qdrant_client import QdrantClient
from qdrant_client.http import models

logger = logging.getLogger(__name__)

qdrant_host = settings.QDRANT_HOST
qdrant_port = settings.QDRANT_PORT


class HistoryService:
    def __init__(self):
        self.client = QdrantClient(host=qdrant_host, port=int(qdrant_port))
        self.history_collection_name = "history"
        self.inactive_history_collection_name = "history_inactive"

    def _scroll_all_points(self, collection_name: str, scroll_filter=None, with_vectors: bool = False):
        """Paginate through an entire Qdrant collection instead of relying on a single page."""
        points = []
        offset = None
        while True:
            batch, offset = self.client.scroll(
                collection_name=collection_name,
                scroll_filter=scroll_filter,
                limit=10000,
                with_vectors=with_vectors,
                offset=offset,
            )
            points.extend(batch)
            if offset is None:
                break
        return points

    def delete_history(self, file_id: str, session_id: str = None):
        try:
            scroll_filter = None
            if session_id:
                scroll_filter = models.Filter(
                    must=[
                        models.FieldCondition(
                            key="session_id",
                            match=models.MatchValue(value=session_id)
                        )
                    ]
                )

            points = self._scroll_all_points(self.history_collection_name, scroll_filter)
            ids_to_delete = [
                point.id for point in points
                if file_id in point.payload.get('related_doc', '').split(',')
            ]

            if ids_to_delete:
                self.client.delete(
                    collection_name=self.history_collection_name,
                    points_selector=models.PointIdsList(points=ids_to_delete)
                )
                logger.info(f"Deleted {len(ids_to_delete)} history entries from active collection")

            points_inactive = self._scroll_all_points(self.inactive_history_collection_name, scroll_filter)
            inactive_ids_to_delete = [
                point.id for point in points_inactive
                if file_id in point.payload.get('related_doc', '').split(',')
            ]

            if inactive_ids_to_delete:
                self.client.delete(
                    collection_name=self.inactive_history_collection_name,
                    points_selector=models.PointIdsList(points=inactive_ids_to_delete)
                )
                logger.info(f"Deleted {len(inactive_ids_to_delete)} history entries from inactive collection")
            return True

        except Exception as e:
            logger.error(f"Error delete history for file_id {file_id}: {e}")
            return False

    def deactivate_history(self, file_id: str, session_id: str = None):
        scroll_filter = None
        if session_id:
            scroll_filter = models.Filter(
                must=[
                    models.FieldCondition(
                        key="session_id",
                        match=models.MatchValue(value=session_id)
                    )
                ]
            )

        points = self._scroll_all_points(self.history_collection_name, scroll_filter, with_vectors=True)

        ans_to_move = []
        ids_to_move = []

        for point in points:
            payload = point.payload
            related_doc_ids = payload.get('related_doc', '').split(',')

            if file_id in related_doc_ids:
                payload_copy = payload.copy()
                payload_copy['is_active'] = False
                point_to_move = models.PointStruct(
                    id=point.id,
                    vector=point.vector,
                    payload=payload_copy
                )
                ans_to_move.append(point_to_move)
                ids_to_move.append(point.id)

        if not ans_to_move:
            logger.info("No history found")
            return False

        self.client.upsert(collection_name=self.inactive_history_collection_name, points=ans_to_move)

        verify_points = self.client.retrieve(
            collection_name=self.inactive_history_collection_name,
            ids=[ids_to_move[0]]
        )
        if not verify_points:
            logger.warning("Warning: History entry was not moved to inactive collection")
            return False

        self.client.delete(
            collection_name=self.history_collection_name,
            points_selector=models.PointIdsList(points=ids_to_move)
        )
        return True

    def activate_history(self, file_id: str, session_id: str = None):
        scroll_filter = None
        if session_id:
            scroll_filter = models.Filter(
                must=[
                    models.FieldCondition(
                        key="session_id",
                        match=models.MatchValue(value=session_id)
                    )
                ]
            )

        points = self._scroll_all_points(self.inactive_history_collection_name, scroll_filter, with_vectors=True)

        ans_to_move = []
        ids_to_move = []

        for point in points:
            payload = point.payload
            related_doc_ids = payload.get('related_doc', '').split(',')

            if file_id in related_doc_ids:
                payload_copy = payload.copy()
                payload_copy['is_active'] = True
                point_to_move = models.PointStruct(
                    id=point.id,
                    vector=point.vector,
                    payload=payload_copy
                )
                ans_to_move.append(point_to_move)
                ids_to_move.append(point.id)

        if ans_to_move:
            self.client.upsert(collection_name=self.history_collection_name, points=ans_to_move)

            self.client.delete(
                collection_name=self.inactive_history_collection_name,
                points_selector=models.PointIdsList(points=ids_to_move)
            )

        return True
