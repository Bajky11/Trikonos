from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('orders', '0012_pohoda_invoice_sync_export')]
    operations = [
        migrations.CreateModel(
            name='ComgateConfig',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('mode', models.CharField(choices=[('OFF', 'Vypnuto'), ('DEMO', 'Místní simulace'),
                                                   ('TEST', 'Testovací brána')], default='OFF', max_length=8)),
                ('merchant', models.CharField(blank=True, max_length=64)),
                ('encrypted_secret', models.TextField(blank=True)),
            ],
        ),
    ]
