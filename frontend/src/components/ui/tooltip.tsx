"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

// Simple tooltip using title attribute fallback + a hover badge
interface TooltipProps {
  children: React.ReactNode;
  content: string;
}

const Tooltip = ({ children, content }: TooltipProps) => (
  <span className="relative inline-block" title={content}>
    {children}
  </span>
);
Tooltip.displayName = "Tooltip";

interface TooltipTriggerProps {}
const TooltipTrigger = ({ children }: TooltipTriggerProps & React.HTMLAttributes<HTMLButtonElement>) => (
  <button className="inline" {...(children as any)}>
    {children}
  </button>
);
TooltipTrigger.displayName = "TooltipTrigger";

interface TooltipContentProps {}
const TooltipContent = ({ children, ...props }: TooltipContentProps & React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("z-50 rounded-md border bg-popover px-3 py-1.5 text-sm text-popover-foreground shadow-md", props.className)} {...props}>
    {children}
  </div>
);
TooltipContent.displayName = "TooltipContent";

export { Tooltip, TooltipTrigger, TooltipContent };
