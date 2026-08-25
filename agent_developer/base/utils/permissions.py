from rest_framework import status

from .api_response import error_response


def is_superadmin_user(user) -> bool:
    """True if the user is a Django superuser or a member of the SuperAdmin group."""
    return bool(
        user
        and user.is_authenticated
        and (user.is_superuser or user.groups.filter(name__iexact="superadmin").exists())
    )


def require_superadmin(request):
    """Return a 403 error Response if the requester isn't SuperAdmin, else None."""
    if not is_superadmin_user(request.user):
        return error_response("Permission denied.", status_code=status.HTTP_403_FORBIDDEN)
    return None


def is_admin_or_superadmin_user(user) -> bool:
    """True if the user is a Django superuser or a member of the Admin/SuperAdmin group."""
    return bool(
        user
        and user.is_authenticated
        and (
            user.is_superuser
            or user.groups.filter(name__iexact="superadmin").exists()
            or user.groups.filter(name__iexact="admin").exists()
        )
    )


def require_admin_or_superadmin(request):
    """Return a 403 error Response if the requester isn't Admin or SuperAdmin, else None."""
    if not is_admin_or_superadmin_user(request.user):
        return error_response("Permission denied.", status_code=status.HTTP_403_FORBIDDEN)
    return None
