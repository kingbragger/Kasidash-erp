"use client";

import { toast, Toaster } from "sonner";

export function Toast() {
  return (
    <div className="bottom-0 right-0 z-[100] p-6">
      <Toaster position="bottom-right" />
    </div>
  );
}

export { toast };
export { Toaster };
