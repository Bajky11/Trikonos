from django.urls import path
from rest_framework.routers import DefaultRouter

from .admin_comgate_views import AdminComgateView
from .admin_pohoda_views import AdminPohodaInvoiceViewSet
from .admin_production_views import ProductionItemStatusView, ProductionOrdersView, ProductionPlacementsView, ProductionStartView, ProductionSummaryView
from .admin_views import AdminCustomPrintPriceView, AdminOrderViewSet, AdminQuantityDiscountViewSet

router = DefaultRouter(trailing_slash=False)
router.register('quantity-discounts', AdminQuantityDiscountViewSet, basename='admin-quantity-discount')
router.register('orders', AdminOrderViewSet, basename='admin-order')
router.register('pohoda-invoices', AdminPohodaInvoiceViewSet, basename='admin-pohoda-invoice')

urlpatterns = [
    path('comgate/config', AdminComgateView.as_view(), name='admin-comgate-config'),
    path('production/summary', ProductionSummaryView.as_view(), name='admin-production-summary'),
    path('production/orders', ProductionOrdersView.as_view(), name='admin-production-orders'),
    path('production/orders/<uuid:order_id>/start', ProductionStartView.as_view(), name='admin-production-start'),
    path('production/orders/<uuid:order_id>/items/<uuid:item_id>', ProductionItemStatusView.as_view(), name='admin-production-item-status'),
    path('production/placements', ProductionPlacementsView.as_view(), name='admin-production-placements'),
    path(
        'custom-print-price',
        AdminCustomPrintPriceView.as_view({'get': 'retrieve', 'put': 'update'}),
        name='admin-custom-print-price',
    ),
] + router.urls
