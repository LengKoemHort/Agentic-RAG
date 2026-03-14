# Multi-Node / HA Deployment Strategy

To deploy Next.js with High Availability (HA), you need to remove single points of failure.

## 1. Architecture Overview
Typical HA setup for Next.js:

```mermaid
graph TD
    Client[User] --> LB[Load Balancer]
    subgraph "Application Cluster"
        LB --> Node1[Next.js Node 1]
        LB --> Node2[Next.js Node 2]
        LB --> Node3[Next.js Node 3]
    end
    Node1 --> Cache[Shared Cache (Redis)]
    Node2 --> Cache
    Node3 --> Cache
    Node1 --> API[Backend API]
    Node2 --> API
    Node3 --> API
```

## 2. Key Components

### A. Load Balancer (LB)
- **Role**: Distributes traffic across nodes. Handles SSL termination (HTTPS).
- **Choices**: Nginx, HAProxy, Caddy (which you already use), or Cloud LBs (AWS ALB, Google Load Balancer).
- **Configuration**: Needs "Sticky Sessions" (Session Affinity) if you use server-side sessions, but for stateles JWT (likely your case), Round Robin is fine.

### B. Containerization (Docker)
You must containerize the application.
- Create a `Dockerfile` optimized for production (Multi-stage build).
- Create a `docker-compose.yml` or Kubernetes manifest.

### C. Shared Cache (Critical for Next.js)
Next.js uses file-system cache (ISR, Data Cache) by default.
- **Problem**: In multi-node, Node 1 caches a page, but Node 2 doesn't know. Users might see inconsistent data.
- **Solution**: Use a **Shared CacheHandler** with Redis.
  - Library: `@neshca/cache-handler` or clean custom implementation.
  - *Note*: If you don't use ISR (Incremental Static Regeneration) and heavily rely on `force-dynamic` or client-side fetching, this is less critical but still recommended for `next/image` optimization.

## 3. Recommended Process

1.  **Dockerize**: Create a production `Dockerfile`.
2.  **Orchestrate**:
    - **Simple**: Docker Swarm.
    - **Standard**: Kubernetes (K8s) - *Recommended if you have ops capacity.*
    - **Bare Metal**: PM2 Cluster mode on multiple servers + Nginx Upstream.
3.  **CI/CD**: Build the Docker image, push to registry, deploy to nodes.

## 4. Implementation Steps CheckList

- [ ] Create `Dockerfile` (Multi-stage).
- [ ] Set up Redis for shared cache (Optional but recommended).
- [ ] Configure `next.config.js` to use custom cache handler (if using Redis).
- [ ] Set up Load Balancer (Nginx/Caddy) with upstream pool.

## 5. Technical Examples

### A. Production Dockerfile
Create a file named `Dockerfile` in the root:
```dockerfile
# 1. Base image
FROM node:18-alpine AS base

# 2. Dependencies
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# 3. Builder
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Disable telemetry
ENV NEXT_TELEMETRY_DISABLED 1
RUN npm run build

# 4. Runner
FROM base AS runner
WORKDIR /app
ENV NODE_ENV production
ENV NEXT_TELEMETRY_DISABLED 1

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000
ENV PORT 3000
CMD ["node", "server.js"]
```
*Note: You need to set `output: "standalone"` in `next.config.ts` for this to work perfectly.*

### B. Docker Compose (Simple HA Simulation)
Create `docker-compose.yml`:
```yaml
version: '3'
services:
  nextjs-1:
    build: .
    restart: always
    ports:
      - "3001:3000"
  
  nextjs-2:
    build: .
    restart: always
    ports:
      - "3002:3000"

  load-balancer:
    image: nginx:alpine
    ports:
      - "80:80"
    volumes:
      - ./nginx.conf:/etc/nginx/nginx.conf:ro
    depends_on:
      - nextjs-1
      - nextjs-2
```

### C. Nginx Config (`nginx.conf`)
```nginx
events { worker_connections 1024; }

http {
    upstream nextjs_upstream {
        server nextjs-1:3000;
        server nextjs-2:3000;
    }

    server {
        listen 80;
        
        location / {
            proxy_pass http://nextjs_upstream;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }
    }
}
```

