from rest_framework.response import Response
from rest_framework import status

def success_response(message="Success", data=None, status_code=status.HTTP_200_OK):
    return Response(
        {
            "result": "Success",
            "status_code": status_code,
            "result_message": message,
            "body": data,
        },
        status=status_code,
    )

def error_response(message, data=None, status_code=status.HTTP_400_BAD_REQUEST):
    response_data = {
        "result": "Error",
        "status_code": status_code,
        "result_message": message,
        "body": data,
    }
    return Response(response_data, status=status_code)







