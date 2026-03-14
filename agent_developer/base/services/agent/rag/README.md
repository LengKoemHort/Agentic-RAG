### RAG LLM provider (reference-only)

This RAG service uses LangChain. The default LLM is Google Gemini. If you want to try other providers (OpenAI), follow the official LangChain integration guides below for installation, environment variables, and usage details.

Provider docs:

- Google Gemini: https://python.langchain.com/docs/integrations/chat/google_generative_ai/
- OpenAI: https://python.langchain.com/docs/integrations/chat/openai/

### Where to change in code

- `app/base/services/agent/rag/services/generative.py`

  - Update the chat model instantiation used by `ResponseGenerationService`.

- `app/base/services/agent/rag/services/document_loader.py`
  - Update the chat model used for PDF-related processing. Make sure the LLM provider support media or pdf input.

### After adding a new provider.

- Add the provider packages to `app/requirements.txt` (e.g., `langchain-openai`, plus the provider SDK).
- Rebuild the app images and restart the services.
- Make sure to add new environment variables to configure :
  - For instance, OPENAI_MODEL: "Model name", OPENAI_API_KEY : "API KEY".  
