from django.db.models.signals import post_save, post_delete
from django.dispatch import receiver


@receiver(post_save, sender="document.Document")
def on_document_save(sender, **kwargs):
    pass


@receiver(post_delete, sender="document.Document")
def on_document_delete(sender, **kwargs):
    pass
