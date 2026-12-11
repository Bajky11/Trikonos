from django.db import models, transaction
from django.db.models.signals import post_delete
from django.dispatch import receiver

from .cut import Cut
from .print_area import PrintArea
from .product_type import ProductType


class GarmentMockup(models.Model):
    """`cut=None` and/or `print_area=None` mean "generic" on that axis - a
    mockup that applies to every cut, and/or every print area, of this
    product type until a more specific row exists. CatalogOptionsView (the
    public endpoint) and the three admin/customer consumers that pick a
    background image all fall back from the most specific match (exact cut
    + exact print area) down to the fully generic one, so an admin can
    upload a single shared mockup instead of repeating it per cut/side, but
    can still override just one cut or just one side when it genuinely
    looks different.
    """
    product_type = models.ForeignKey(ProductType, on_delete=models.CASCADE)
    cut = models.ForeignKey(Cut, on_delete=models.CASCADE, null=True, blank=True)
    print_area = models.ForeignKey(PrintArea, on_delete=models.CASCADE, null=True, blank=True)
    image = models.ImageField(upload_to='garment-mockups', max_length=255)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['product_type', 'cut', 'print_area'], name='unique_garment_mockup',
            ),
        ]


@receiver(post_delete, sender=GarmentMockup)
def delete_mockup_file(sender, instance, using, **kwargs):
    field = instance.image
    if field:
        transaction.on_commit(lambda: field.storage.delete(field.name), using=using, robust=True)
