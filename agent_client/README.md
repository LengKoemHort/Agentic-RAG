# DocBot — Frontend (agent_client)

A **Next.js 15** enterprise chat interface for the DocBot Agentic RAG system. Provides AI-powered document Q&A, document management, session history, and admin feedback review — supporting **Khmer and English** languages.

---

## ✨ Features

- 💬 **AI Chat** — Streaming responses with citations, thumbs up/down feedback, copy-to-clipboard
- 📄 **Document Management** — Upload, version control, archive, restore, and view PDFs inline
- 🔍 **Document Search** — Full-text search across all indexed documents
- 🗂️ **Chat Sessions** — Persistent chat history with rename, archive, and delete
- 🌐 **Bilingual UI** — Khmer and English support throughout
- 📊 **Admin Feedback Page** — Superadmin review of user feedback submissions
- 🌙 **Dark / Light Mode** — System-aware theme toggle
- 📱 **Responsive** — Mobile-friendly sidebar and layouts
- 🔐 **JWT Auth** — Token-based authentication with auto-refresh; optional LDAP/AD integration

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 15 (App Router, Turbopack) |
| Language | TypeScript |
| Styling | Tailwind CSS + shadcn/ui |
| State | React Context + TanStack Query |
| HTTP | Axios |
| Animation | Framer Motion |
| PDF Viewer | pdfjs-dist / react-pdf |
| Forms & Validation | Zod |
| Tables | TanStack Table |

---

## 🚀 Quick Start

### Prerequisites

- **Node.js 18+**
- **npm** or yarn
- Backend API running — see [`agent_developer` README](../agent_developer/README.md)

### 1. Configure environment

```bash
cp .env.example .env
```

Edit `.env` and set your values:

```env
NEXT_PUBLIC_API_BASE_URL=https://api.your-domain.com       # Production backend URL
NEXT_PUBLIC_API_BASE_URL_LOCALHOST=http://localhost:8000    # Local backend URL
FRONTEND_URL=https://your-domain.com
HOST=0.0.0.0
PORT=3000
```

### 2. Install dependencies

```bash
npm install
```

> **⚠️ Corporate network issue?** If `npm install` fails:
> ```bash
> npm config set registry https://registry.npmjs.org/
> npm config set strict-ssl false
> ```

### 3. Start the development server

```bash
npm run dev
```

Open **http://localhost:3000** in your browser and log in with your credentials.

---

## 📜 Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start dev server with Turbopack (port 3000) |
| `npm run build` | Build for production |
| `npm run start` | Start the production build |
| `npm run lint` | Run ESLint |
| `npm run dev:https` | Start dev server with HTTPS (uses `server.cjs`) |

---

## 📁 Project Structure

```
agent_client/
├── src/
│   ├── app/
│   │   ├── (auth)/                      # Login page
│   │   ├── (main)/
│   │   │   ├── _chatbot/                # Chat interface + components
│   │   │   │   ├── [[...id]]/page.tsx   # Main chat page (session routing)
│   │   │   │   └── (components)/        # ChatInput, MessageCard, etc.
│   │   │   ├── _document-management/    # Document list, upload, archive
│   │   │   ├── feedback/                # Admin feedback review page
│   │   │   ├── profile/                 # User profile settings
│   │   │   └── settings/                # App settings
│   │   └── v/[id]/                      # Inline PDF viewer
│   ├── components/
│   │   ├── Header/                      # Top bar & user profile
│   │   ├── Sidebar/                     # Navigation sidebar + history
│   │   ├── mobile/                      # Mobile-specific layouts
│   │   ├── ui/                          # Base UI primitives (shadcn/ui)
│   │   ├── SearchModal.tsx              # Global document search
│   │   └── document-references.tsx      # Citation display component
│   ├── context/
│   │   └── ChatContext.tsx              # Chat session & message state
│   ├── hooks/
│   │   ├── useChatAutoScroll.ts         # Auto-scroll on new messages
│   │   ├── useOptimizedStreaming.ts      # Streaming response handler
│   │   └── useErrorHandler.ts           # Global error handling
│   ├── services/
│   │   ├── chats/chat.service.tsx        # Chat & session API calls
│   │   ├── documents/document.service.tsx
│   │   └── users/user.service.tsx
│   ├── types/                           # TypeScript type definitions
│   └── lib/
│       └── axios.tsx                    # Axios instance with JWT interceptors
├── public/                              # Static assets
├── .env.example                         # Environment variable template
├── next.config.ts                       # Next.js config
├── tailwind.config.mjs                  # Tailwind config
└── package.json
```

---

## 🔑 Environment Variables

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | ✅ | Production backend base URL |
| `NEXT_PUBLIC_API_BASE_URL_LOCALHOST` | ✅ | Local backend base URL |
| `FRONTEND_URL` | ✅ | Frontend public URL |
| `HOST` | — | Server bind host (default: `0.0.0.0`) |
| `PORT` | — | Server port (default: `3000`) |
| `HTTPS_KEY_PATH` | — | Path to TLS key (for HTTPS mode) |
| `HTTPS_CERT_PATH` | — | Path to TLS cert (for HTTPS mode) |
| `DOC_CONVERTER_HOST/PORT` | — | Document converter service address |

---

## 🏗️ Production Build

```bash
npm run build
npm run start
```

Or with Docker — see the root `docker-compose.yml`.

## 📖 Further Reading

- [Next.js Deployment Docs](https://nextjs.org/docs/pages/getting-started/deploying)
- [Backend README](../agent_developer/README.md)
