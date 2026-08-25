/**
 * Navigation utility for programmatic redirects
 * Replaces hard window.location calls with Next.js router navigation
 */

import { useRouter } from 'next/navigation';
import { logger } from './logger';

export function useNavigation() {
  const router = useRouter();

  const redirectToLogin = () => {
    logger.info('navigation', 'Redirecting to login');
    router.push('/auth/login');
  };

  const redirectToChat = () => {
    logger.info('navigation', 'Redirecting to chat');
    router.push('/c');
  };

  const redirectToDocuments = () => {
    logger.info('navigation', 'Redirecting to documents');
    router.push('/d');
  };

  const redirectToChatSession = (sessionId: string) => {
    logger.info('navigation', `Redirecting to chat session: ${sessionId}`);
    router.push(`/c/${sessionId}`);
  };

  return {
    router,
    redirectToLogin,
    redirectToChat,
    redirectToDocuments,
    redirectToChatSession,
  };
}

// Non-hook version for use in services/utils
export class NavigationManager {
  private static instance: NavigationManager;

  private router: ReturnType<typeof useRouter> | null = null;

  private constructor() {}

  static getInstance(): NavigationManager {
    if (!NavigationManager.instance) {
      NavigationManager.instance = new NavigationManager();
    }
    return NavigationManager.instance;
  }

  setRouter(router: ReturnType<typeof useRouter>) {
    this.router = router;
  }

  redirectToLogin() {
    if (this.router) {
      logger.info('navigation', 'Redirecting to login');
      this.router.push('/auth/login');
    }
  }

  redirectToChat() {
    if (this.router) {
      logger.info('navigation', 'Redirecting to chat');
      this.router.push('/c');
    }
  }

  redirectToDocuments() {
    if (this.router) {
      logger.info('navigation', 'Redirecting to documents');
      this.router.push('/d');
    }
  }

  redirectToChatSession(sessionId: string) {
    if (this.router) {
      logger.info('navigation', `Redirecting to chat session: ${sessionId}`);
      this.router.push(`/c/${sessionId}`);
    }
  }
}
