from .middlewares import TraceIDMiddleware, CustomErrorHandlerMiddleware, URLPatternMiddlewareMixin

__all__ = ['TraceIDMiddleware', 'CustomErrorHandlerMiddleware', 'URLPatternMiddlewareMixin']

# Add port redirect middleware
import logging
from django.http import HttpResponsePermanentRedirect
from django.utils.deprecation import MiddlewareMixin

logger = logging.getLogger(__name__)

class PortRedirectMiddleware(MiddlewareMixin):
    """Redirect requests from port 8000 to port 80 (nginx reverse proxy)"""
    
    def process_request(self, request):
        # Check if request is on port 8000 (development/backend port)
        http_host = request.META.get('HTTP_HOST', '')
        server_port = request.META.get('SERVER_PORT', '')
        
        # Only redirect if accessed via port 8000 from non-localhost
        if ':8000' in http_host or server_port == '8000':
            # Check if it's not a localhost request (localhost should use 8000)
            remote_addr = request.META.get('REMOTE_ADDR', '')
            if remote_addr not in ['127.0.0.1', 'localhost', '::1']:
                # Redirect to port 80 (nginx) - always use HTTP for port 80
                new_host = http_host.replace(':8000', '')
                redirect_url = f"http://{new_host}{request.path}"
                if request.GET:
                    redirect_url += f"?{request.GET.urlencode()}"
                logger.info(f"Redirecting from port 8000 to nginx: {http_host} → {new_host}")
                return HttpResponsePermanentRedirect(redirect_url)
        
        return None
