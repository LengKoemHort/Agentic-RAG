import os
import tempfile
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from base.application.document_indexing import create_document_indexing_job
from department.models import Department
from docs_type.models import DocumentType
from document.models import Document, DocumentIndexingJob
from document.serializers import DocumentListSerializer
from document.tasks import index_document_indexing_job


class UploadNewVersionTests(APITestCase):
    def setUp(self):
        self.temp_media_dir = tempfile.TemporaryDirectory()
        media_override = override_settings(MEDIA_ROOT=self.temp_media_dir.name)
        media_override.enable()
        self.addCleanup(media_override.disable)
        self.addCleanup(self.temp_media_dir.cleanup)

        user_model = get_user_model()
        self.user = user_model.objects.create_user(
            username="version_uploader",
            email="version_uploader@example.com",
            password="testpass123",
            first_name="Version",
            last_name="Uploader",
            employee_id="EMP-001",
        )
        upload_permission = Permission.objects.get(codename="can_upload_document")
        self.user.user_permissions.add(upload_permission)
        self.client.force_authenticate(self.user)

        self.department = Department.objects.create(name="Operations")
        self.doc_type = DocumentType.objects.create(
            name="policy",
            presentation="Policy",
        )
        self.document = Document.objects.create(
            title="Travel Policy",
            description="Original version",
            department=self.department,
            type=self.doc_type,
            version=Decimal("1.0"),
            total_versions=1,
            original_filename="travel-policy-v1.pdf",
            stored_filename="travel-policy-v1.pdf",
            file_path="documents/travel-policy-v1.pdf",
            file_size=18,
            file_format="pdf",
            publisher_id=str(self.user.id),
            publisher_name="Version Uploader",
            is_latest_version=True,
        )

    @patch(
        "document.views.enqueue_document_indexing",
        return_value=SimpleNamespace(job=SimpleNamespace(id="job-1")),
    )
    def test_upload_new_version_accepts_post_and_creates_version(self, _mock_enqueue):
        uploaded_file = SimpleUploadedFile(
            "travel-policy-v2.pdf",
            b"%PDF-1.4\nupdated policy\n",
            content_type="application/pdf",
        )
        response = self.client.post(
            f"/api/documents/{self.document.id}/upload-version/",
            {"file": uploaded_file, "title": "Travel Policy Updated"},
            format="multipart",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.document.refresh_from_db()

        self.assertFalse(self.document.is_latest_version)
        self.assertEqual(self.document.total_versions, 2)

        new_version = Document.objects.exclude(id=self.document.id).get()
        self.assertEqual(new_version.title, "Travel Policy Updated")
        self.assertEqual(new_version.version, Decimal("2"))
        self.assertTrue(new_version.is_latest_version)
        self.assertEqual(new_version.parent_document_id, self.document.id)
        self.assertEqual(new_version.file_format, "pdf")
        self.assertEqual(response.data["body"]["id"], str(new_version.id))

    @patch("document.tasks.finalize_document_indexing_job.delay")
    @patch("document.tasks._run_vector_processing")
    @patch(
        "document.tasks.deactivate_document_from_rag",
        return_value={"success": True},
    )
    def test_indexing_new_version_deactivates_previous_family_vectors(
        self,
        mock_deactivate,
        mock_run_vector_processing,
        _mock_finalize,
    ):
        os.makedirs(os.path.join(self.temp_media_dir.name, "documents"), exist_ok=True)
        new_file_path = os.path.join("documents", "travel-policy-renamed.pdf")
        with open(os.path.join(self.temp_media_dir.name, new_file_path), "wb") as file_handle:
            file_handle.write(b"%PDF-1.4\nlatest version\n")

        self.document.is_latest_version = False
        self.document.is_vector_processed = True
        self.document.save(update_fields=["is_latest_version", "is_vector_processed"])

        new_version = Document.objects.create(
            title="Travel Policy",
            description="Updated version",
            department=self.department,
            type=self.doc_type,
            version=Decimal("2.0"),
            total_versions=2,
            parent_document=self.document,
            original_filename="travel-policy-renamed.pdf",
            stored_filename="travel-policy-renamed.pdf",
            file_path=new_file_path,
            file_size=22,
            file_format="pdf",
            publisher_id=str(self.user.id),
            publisher_name="Version Uploader",
            is_latest_version=True,
        )

        job = create_document_indexing_job(new_version)
        index_document_indexing_job(str(job.id))

        mock_deactivate.assert_called_once_with(
            file_id=str(self.document.id),
            file_type=self.doc_type.name,
        )
        mock_run_vector_processing.assert_called_once()

    def test_document_list_serializer_surfaces_vector_cleanup_stage(self):
        job = create_document_indexing_job(self.document)
        job.status = DocumentIndexingJob.STATUS_RUNNING
        job.stage = DocumentIndexingJob.STAGE_DEACTIVATING_PREVIOUS_VERSIONS
        job.save(update_fields=["status", "stage", "updated_at"])

        serialized = DocumentListSerializer(self.document).data

        self.assertEqual(serialized["status"], "Updating Index")
        self.assertEqual(
            serialized["indexing_stage"],
            DocumentIndexingJob.STAGE_DEACTIVATING_PREVIOUS_VERSIONS,
        )
        self.assertEqual(
            serialized["indexing_message"],
            "Deactivating previous version vectors before indexing the new version.",
        )
