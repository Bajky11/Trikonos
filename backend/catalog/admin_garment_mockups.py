from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAdmin
from .mockups import MockupUploadSerializer, delete_after_commit, save_mockup
from .models import Cut, GarmentMockup, PrintArea, ProductType

_PARAMS = [
    OpenApiParameter(
        'cutId', type=str, location=OpenApiParameter.QUERY, required=False,
        description='Střih, pro který tento podklad platí. Bez parametru jde o podklad sdílený pro všechny střihy.',
    ),
    OpenApiParameter(
        'printAreaId', type=str, location=OpenApiParameter.QUERY, required=False,
        description=(
            'Tisková plocha (strana oděvu), pro kterou tento podklad platí. Bez '
            'parametru jde o obecný/výchozí podklad použitý, dokud daná strana '
            'nemá vlastní.'
        ),
    ),
]


class AdminGarmentMockupView(APIView):
    permission_classes = [IsAdmin]
    parser_classes = [MultiPartParser]

    def _cut(self):
        cut_id = self.request.query_params.get('cutId')
        return get_object_or_404(Cut, pk=cut_id) if cut_id else None

    def _print_area(self, product_type_id):
        print_area_id = self.request.query_params.get('printAreaId')
        if not print_area_id:
            return None
        return get_object_or_404(PrintArea, pk=print_area_id, product_type_id=product_type_id)

    @extend_schema(
        operation_id='adminGarmentMockupUpdate', request=MockupUploadSerializer,
        parameters=_PARAMS, responses={204: None},
    )
    @transaction.atomic
    def put(self, request, product_type_id):
        upload = MockupUploadSerializer(data=request.data)
        upload.is_valid(raise_exception=True)
        product_type = get_object_or_404(ProductType.objects.select_for_update(), pk=product_type_id)
        cut = self._cut()
        print_area = self._print_area(product_type_id)
        mockup = GarmentMockup.objects.filter(product_type=product_type, cut=cut, print_area=print_area).first()
        if mockup:
            delete_after_commit(mockup.image)
        else:
            mockup = GarmentMockup(product_type=product_type, cut=cut, print_area=print_area)
        save_mockup(mockup.image, upload.validated_data['file'])
        mockup.save()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(operation_id='adminGarmentMockupDestroy', parameters=_PARAMS, responses={204: None})
    @transaction.atomic
    def delete(self, request, product_type_id):
        get_object_or_404(ProductType.objects.select_for_update(), pk=product_type_id)
        cut = self._cut()
        print_area = self._print_area(product_type_id)
        mockup = GarmentMockup.objects.filter(product_type_id=product_type_id, cut=cut, print_area=print_area).first()
        if mockup:
            mockup.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
