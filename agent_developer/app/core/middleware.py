import re
import time
import logging
from typing import Callable
from django.utils.deprecation import MiddlewareMixin
from django.http import HttpRequest, HttpResponse

_UUID_RE = re.compile(r'/[a-f0-9-]{36}')
_ID_RE = re.compile(r'/\d+')

logger = logging.getLogger(__name__)


class APIMetricsMiddleware(MiddlewareMixin):
    EXCLUDED_PATHS = {"/health/", "/metrics/", "/admin/"}

    def __init__(self, get_response: Callable):
        self.get_response = get_response
        super().__init__(get_response)

    def process_request(self, request: HttpRequest):
        request._start_time = time.time()
        request._endpoint = self._normalize_path(request.path)
        return None

    def process_response(self, request: HttpRequest, response: HttpResponse) -> HttpResponse:
        if request.path in self.EXCLUDED_PATHS:
            return response
        if hasattr(request, "_start_time"):
            duration = time.time() - request._start_time
            endpoint = getattr(request, "_endpoint", request.path)
            method = request.method
            status = response.status_code

            logger.info(
                f"API Request: {method} {endpoint}",
                extra={
                    "method": method,
                    "endpoint": endpoint,
                    "status": status,
                    "duration_ms": duration * 1000,
                }
            )
        return response

    def process_exception(self, request: HttpRequest, exception: Exception):
        endpoint = getattr(request, "_endpoint", request.path)
        method = request.method
        logger.error(
            f"API Exception: {method} {endpoint}",
            exc_info=True,
            extra={
                "method": method,
                "endpoint": endpoint,
            }
        )
        return None

    @staticmethod
    def _normalize_path(path: str) -> str:
        path = _UUID_RE.sub('/:id', path)
        return _ID_RE.sub('/:id', path)


class RequestIDMiddleware(MiddlewareMixin):
    def process_request(self, request: HttpRequest):
        import uuid
        request_id = request.META.get("HTTP_X_REQUEST_ID") or str(uuid.uuid4())
        request.request_id = request_id
        return None

    def process_response(self, request: HttpRequest, response: HttpResponse) -> HttpResponse:
        if hasattr(request, "request_id"):
            response["X-Request-ID"] = request.request_id
        return response
