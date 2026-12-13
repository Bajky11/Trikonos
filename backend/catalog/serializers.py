from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from .availability import offered_garments, VARIANT_FIELDS
from .models import Category, Motif, Season


class CategorySerializer(serializers.ModelSerializer):
    """Public shape. `motif_count` is annotated on the viewset's queryset -
    counting only active motifs, not a raw reverse-FK count.
    """
    motif_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Category
        fields = ['id', 'name', 'slug', 'position', 'motif_count']


class MotifCategoryRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ['name', 'slug']


class MotifListSerializer(serializers.ModelSerializer):
    category = MotifCategoryRefSerializer(read_only=True)
    currency = serializers.SerializerMethodField()
    main_image = serializers.SerializerMethodField()

    class Meta:
        model = Motif
        fields = ['id', 'slug', 'name', 'price', 'currency', 'main_image', 'category']

    def get_currency(self, obj) -> str:
        return 'CZK'

    def get_main_image(self, obj) -> str | None:
        images = obj.images or []
        return images[0]['url'] if images else obj.design_image.url if obj.design_image else None


class MotifVariantRefSerializer(serializers.Serializer):
    product_type_id = serializers.UUIDField()
    cut_id = serializers.UUIDField()
    color_id = serializers.UUIDField()
    size = serializers.CharField()


class MotifImageSerializer(serializers.Serializer):
    url = serializers.CharField()
    alt_text = serializers.CharField(required=False, allow_blank=True)
    color_id = serializers.UUIDField(required=False, allow_null=True)
    product_type_id = serializers.UUIDField(required=False, allow_null=True)
    cut_id = serializers.UUIDField(required=False, allow_null=True)


@extend_schema_field(MotifImageSerializer(many=True))
class MotifImagesField(serializers.JSONField):
    """Document the existing JSON shape without changing its representation."""


class MotifPreviewPlacementSerializer(serializers.Serializer):
    product_type_id = serializers.UUIDField()
    print_area_id = serializers.UUIDField(allow_null=True)
    scale = serializers.FloatField(min_value=5, max_value=100000)
    horizontal = serializers.FloatField(min_value=-100000, max_value=100000)
    vertical = serializers.FloatField(min_value=-100000, max_value=100000)
    relative_to_area = serializers.BooleanField(required=False)

    def validate(self, attrs):
        if any(field.required and name not in attrs for name, field in self.fields.items()):
            raise serializers.ValidationError('Incomplete preview placement.')
        if not attrs.get('relative_to_area') and (
            attrs['scale'] > 100 or not 0 <= attrs['horizontal'] <= 100 or not 0 <= attrs['vertical'] <= 100
        ):
            raise serializers.ValidationError('Invalid preview placement.')
        return attrs


class MotifDetailSerializer(serializers.ModelSerializer):
    preview_placements = MotifPreviewPlacementSerializer(many=True, read_only=True)
    default_color_id = serializers.UUIDField(read_only=True, allow_null=True)
    design_image_url = serializers.ImageField(source='design_image', read_only=True, allow_null=True)
    category = MotifCategoryRefSerializer(read_only=True)
    currency = serializers.SerializerMethodField()
    variants = serializers.SerializerMethodField()
    images = MotifImagesField(read_only=True)

    class Meta:
        model = Motif
        fields = ['id', 'slug', 'name', 'description', 'price', 'currency', 'images', 'category', 'variants', 'design_image_url', 'default_color_id', 'preview_placements']

    def get_currency(self, obj) -> str:
        return 'CZK'

    @extend_schema_field(MotifVariantRefSerializer(many=True))
    def get_variants(self, obj):
        return MotifVariantRefSerializer(
            offered_garments(obj).order_by(*VARIANT_FIELDS), many=True,
        ).data


class CatalogOptionPrintAreaSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    width_mm = serializers.IntegerField()
    height_mm = serializers.IntegerField()
    x_mm = serializers.IntegerField(required=False, allow_null=True)
    y_mm = serializers.IntegerField(required=False, allow_null=True)


class CatalogOptionProductTypeSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    price = serializers.IntegerField()
    print_areas = CatalogOptionPrintAreaSerializer(many=True)


class CatalogOptionCutSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()


class CatalogOptionColorSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    hex_value = serializers.CharField()


class CatalogOptionSizeSerializer(serializers.Serializer):
    value = serializers.CharField()
    label = serializers.CharField()


class CatalogOptionCarrierSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    code = serializers.CharField()


class GarmentMockupSerializer(serializers.Serializer):
    product_type_id = serializers.UUIDField()
    cut_id = serializers.UUIDField(required=False, allow_null=True)
    print_area_id = serializers.UUIDField(required=False, allow_null=True)
    url = serializers.CharField()


class CatalogOptionsResponseSerializer(serializers.Serializer):
    garment_variants = MotifVariantRefSerializer(many=True)
    garment_mockups = GarmentMockupSerializer(many=True, required=False)
    product_types = CatalogOptionProductTypeSerializer(many=True)
    cuts = CatalogOptionCutSerializer(many=True)
    colors = CatalogOptionColorSerializer(many=True)
    sizes = CatalogOptionSizeSerializer(many=True)
    carriers = CatalogOptionCarrierSerializer(many=True)


class SeasonSerializer(serializers.ModelSerializer):
    """Public shape of the currently active season banner. `motifs` reuses
    the same shape as `GET /motifs` (so the storefront can render it with
    the existing `ProductCard`/`ProductStrip` components) and only ever
    lists active motifs, in the admin-chosen order.
    """
    motifs = serializers.SerializerMethodField()

    class Meta:
        model = Season
        fields = ['id', 'name', 'tagline', 'cta_label', 'background_color', 'motifs']

    @extend_schema_field(MotifListSerializer(many=True))
    def get_motifs(self, obj):
        season_motifs = (
            obj.season_motifs.filter(motif__is_active=True)
            .select_related('motif', 'motif__category')
            .order_by('position')
        )
        return MotifListSerializer([item.motif for item in season_motifs], many=True).data
