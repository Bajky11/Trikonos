from django.db.models import Q
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import viewsets

from accounts.permissions import IsAdmin
from core.pagination import AdminPagination

from .admin_serializers import AdminPohodaInvoiceListSerializer
from .models import PohodaInvoice

_TAG = ['Admin - POHODA faktury']

_ORDERING_MAP = {
    '-createdAt': '-created_at',
    'createdAt': 'created_at',
}


@method_decorator(never_cache, name='dispatch')
@extend_schema_view(
    list=extend_schema(
        tags=_TAG,
        summary='Evidence vystavených POHODA faktur',
        description=(
            'Všechny aktivní (nenahrazené) `PohodaInvoice` záznamy přes všechny '
            'objednávky, nejnovější první. Akce (vystavit/stáhnout PDF/poslat '
            'e-mailem) zůstávají pod `/admin/orders/{orderId}/pohoda-invoice/...` '
            '- `orderId` je součástí každého řádku. Fulltext `q` hledá podle '
            'čísla objednávky, čísla faktury a zákazníka (e-mail/jméno).'
        ),
        parameters=[
            OpenApiParameter('q', str, OpenApiParameter.QUERY, required=False),
            OpenApiParameter(
                'status', str, OpenApiParameter.QUERY, required=False,
                description='Čárkou oddělené stavy (PENDING, REQUESTED, ISSUED, FAILED).',
            ),
            OpenApiParameter('ordering', str, OpenApiParameter.QUERY, required=False, description='-createdAt (výchozí) nebo createdAt.'),
        ],
    ),
)
class AdminPohodaInvoiceViewSet(viewsets.ReadOnlyModelViewSet):
    """Read-only registry - every mutating action for an invoice lives on
    `AdminOrderViewSet` (keyed by order id), this just lists them.
    """
    permission_classes = [IsAdmin]
    pagination_class = AdminPagination
    serializer_class = AdminPohodaInvoiceListSerializer
    http_method_names = ['get', 'head', 'options']
    filter_backends = []

    def get_queryset(self):
        queryset = (
            PohodaInvoice.objects.exclude(status=PohodaInvoice.Status.SUPERSEDED)
            .select_related('order', 'order__customer')
        )
        params = self.request.query_params

        status_param = params.get('status')
        if status_param:
            queryset = queryset.filter(status__in=[v.strip() for v in status_param.split(',') if v.strip()])

        search_term = params.get('q')
        if search_term:
            queryset = queryset.filter(
                Q(order_number__icontains=search_term)
                | Q(pohoda_invoice_number__icontains=search_term)
                | Q(order__customer__email__icontains=search_term)
                | Q(order__customer__first_name__icontains=search_term)
                | Q(order__customer__last_name__icontains=search_term)
            )

        ordering = _ORDERING_MAP.get(params.get('ordering', '-createdAt'), '-created_at')
        return queryset.order_by(ordering, 'id')
