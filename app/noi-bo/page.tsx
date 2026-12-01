"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { AUTH_SESSION_STORAGE_KEY } from "@/lib/services/auth/AuthService";
import { sidebarService } from "@/lib/services/navigation/SidebarService";

export default function NoiBoPage() {
  const router = useRouter();

  useEffect(() => {
    const storedSession = localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!storedSession) {
      router.replace("/noi-bo/dang-nhap");
      return;
    }

    let role: unknown;
    try {
      const session = JSON.parse(storedSession) as { role?: unknown };
      if (!("role" in session)) {
        router.replace("/noi-bo/dang-nhap");
        return;
      }
      role = session.role;
    } catch {
      localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
      router.replace("/noi-bo/dang-nhap");
      return;
    }

    if (role === null) {
      router.replace("/");
      return;
    }

    const controller = new AbortController();
    sidebarService
      .get(controller.signal)
      .then(({ groups }) => {
        const firstItem = groups.find((group) => group.items.length)?.items[0];
        router.replace(firstItem?.href ?? "/noi-bo/dang-nhap");
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          router.replace("/noi-bo/dang-nhap");
        }
      });

    return () => controller.abort();
  }, [router]);

  return null;
}
