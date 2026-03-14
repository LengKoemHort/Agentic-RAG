"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

interface SessionExpiredToastProps {
    show: boolean;
    onClose: () => void;
    countdown?: number;
}

export default function SessionExpiredToast({
    show,
    onClose,
    countdown = 5
}: SessionExpiredToastProps) {
    const [seconds, setSeconds] = useState(countdown);
    const router = useRouter();

    useEffect(() => {
        if (!show) {
            setSeconds(countdown);
            return;
        }

        const timer = setInterval(() => {
            setSeconds((prev) => {
                if (prev <= 1) {
                    clearInterval(timer);
                    router.push('/login');
                    return 0;
                }
                return prev - 1;
            });
        }, 1000);

        return () => clearInterval(timer);
    }, [show, countdown, router]);

    if (!show) return null;

    return (
        <div className="fixed top-4 right-4 z-50 animate-in slide-in-from-top duration-300">
            <div className="bg-red-50 border-l-4 border-red-500 rounded-lg shadow-lg p-4 max-w-md">
                <div className="flex items-start">
                    <div className="flex-shrink-0">
                        <svg
                            className="h-6 w-6 text-red-500"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                        >
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                            />
                        </svg>
                    </div>
                    <div className="ml-3 flex-1">
                        <h3 className="text-sm font-medium text-red-800">
                            Session Expired
                        </h3>
                        <div className="mt-2 text-sm text-red-700">
                            <p>Your session has expired. Please log in again to continue.</p>
                            <p className="mt-1 font-semibold">
                                Redirecting to login in {seconds} second{seconds !== 1 ? 's' : ''}...
                            </p>
                        </div>
                        <div className="mt-3 flex gap-2">
                            <button
                                onClick={() => router.push('/login')}
                                className="bg-red-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-red-700 transition-colors"
                            >
                                Login Now
                            </button>
                            <button
                                onClick={onClose}
                                className="bg-white text-red-600 px-4 py-2 rounded-md text-sm font-medium border border-red-300 hover:bg-red-50 transition-colors"
                            >
                                Dismiss
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
