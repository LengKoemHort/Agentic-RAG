from django.db.models.signals import post_save, post_delete
from django.dispatch import receiver


@receiver(post_save, sender="chat.ChatSession")
def on_session_save(sender, **kwargs):
    pass


@receiver(post_delete, sender="chat.ChatSession")
def on_session_delete(sender, **kwargs):
    pass


@receiver(post_save, sender="chat.ChatMessage")
def on_message_save(sender, **kwargs):
    pass


@receiver(post_delete, sender="chat.ChatMessage")
def on_message_delete(sender, **kwargs):
    pass
