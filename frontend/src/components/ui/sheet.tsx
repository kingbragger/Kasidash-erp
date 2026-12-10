"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";

const Sheet = DialogPrimitive.Root;
const SheetTrigger = DialogPrimitive.Trigger;

const SheetContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(
  ({ className, ...props }, ref) => {
    return (
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          ref={ref}
          className={cn(
            "fixed top-0 right-0 z-50 grid w-full max-w-[translate-x-[-50%]] h-full translate-x-0 data-[state=closed]:translate-x-full border-l outline-none",
            className
          )}
          {...props}
        />
      </DialogPrimitive.Portal>
    );
  }
);
SheetContent.displayName = DialogPrimitive.Content.displayName;

interface SheetHeaderProps extends React.HTMLAttributes<HTMLDivElement> {}
const SheetHeader = ({ className, ...props }: SheetHeaderProps) => (
  <div className={cn("flex flex-col space-y-1.5 p-6", className)} {...props} />
);
SheetHeader.displayName = "SheetHeader";

interface SheetTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {}
const SheetTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  SheetTitleProps
>(
  ({ className, ...props }, ref) => {
    return (
      <DialogPrimitive.Title ref={ref} className={cn("text-xl font-semibold leading-none tracking-tight", className)} {...props} />
    );
  }
);
SheetTitle.displayName = SheetTitle.displayName;

interface SheetDescriptionProps extends React.HTMLAttributes<HTMLParagraphElement> {}
const SheetDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  SheetDescriptionProps
>(
  ({ className, ...props }, ref) => {
    return (
      <DialogPrimitive.Description ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} />
    );
  }
);
SheetDescription.displayName = SheetDescription.displayName;

interface SheetFooterProps extends React.HTMLAttributes<HTMLDivElement> {}
const SheetFooter = ({ className, ...props }: SheetFooterProps) => (
  <div className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2 p-6", className)} {...props} />
);
SheetFooter.displayName = "SheetFooter";

export { Sheet, SheetTrigger, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter };
