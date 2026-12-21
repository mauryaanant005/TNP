import logging
import uuid

logger = logging.getLogger(__name__)

GENERIC_ERROR_MESSAGE = "An unexpected error occurred. Please try again or contact support."


def safe_error_payload(exc):
    """Log the real exception server-side and return a client-safe error body with a correlation id."""
    correlation_id = str(uuid.uuid4())
    logger.exception("Unhandled error [%s]", correlation_id)
    return {"error": GENERIC_ERROR_MESSAGE, "correlation_id": correlation_id}


def drf_exception_handler(exc, context):
    """Global DRF safety net: known/handled exceptions keep DRF's normal (already-safe) response;
    anything unhandled falls back to a generic message + correlation id instead of propagating
    a raw traceback."""
    from rest_framework.views import exception_handler as drf_default_exception_handler
    from rest_framework.response import Response

    response = drf_default_exception_handler(exc, context)
    if response is not None:
        return response
    return Response(safe_error_payload(exc), status=500)


def handle_500(request):
    """Django (non-DRF) 500 handler: generic JSON message + correlation id instead of the default error page.

    Logs the active exception traceback and request path under the same correlation id
    so production failures can be diagnosed immediately from container logs without
    leaking internals to clients.
    """
    import sys
    from django.http import JsonResponse

    correlation_id = str(uuid.uuid4())
    exc_info = sys.exc_info()
    if exc_info and exc_info[0] is not None:
        logger.error(
            "Unhandled error [%s] on %s %s",
            correlation_id,
            getattr(request, "method", "?"),
            getattr(request, "path", "?"),
            exc_info=exc_info,
        )
    else:
        logger.error(
            "Unhandled error [%s] on %s %s (no active exception)",
            correlation_id,
            getattr(request, "method", "?"),
            getattr(request, "path", "?"),
        )
    return JsonResponse({"error": GENERIC_ERROR_MESSAGE, "correlation_id": correlation_id}, status=500)
