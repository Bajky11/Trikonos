from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('shipping', '0006_courier_pickup_reservations')]

    operations = [
        migrations.AddField(
            model_name='packetaconfig',
            name='widget_api_key',
            field=models.CharField(blank=True, default='', max_length=100),
        ),
    ]
