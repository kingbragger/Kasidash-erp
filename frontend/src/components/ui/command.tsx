"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

interface CommandProps {}
const Command = ({ children, ...props }: CommandProps & React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("relative w-full", props.className)} {...props}>
    {children}
  </div>
);
Command.displayName = "Command";

interface CommandInputProps extends React.InputHTMLAttributes<HTMLInputElement> {}
const CommandInput = React.forwardRef<HTMLInputElement, CommandInputProps>(
  ({ className, ...props }, ref) => (
    <input ref={ref} className={cn("w-full px-4 py-3 text-sm outline-none", className)} {...props} />
  )
);
CommandInput.displayName = "CommandInput";

interface CommandListProps {}
const CommandList = ({ children, ...props }: CommandListProps & React.HTMLAttributes<HTMLUListElement>) => (
  <ul className={cn("p-1", props.className)} {...props}>
    {children}
  </ul>
);
CommandList.displayName = "CommandList";

interface CommandEmptyProps {}
const CommandEmpty = ({ children, ...props }: CommandEmptyProps & React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("py-6 text-center text-sm", props.className)} {...props}>
    {children}
  </div>
);
CommandEmpty.displayName = "CommandEmpty";

interface CommandGroupProps {}
const CommandGroup = ({ children, ...props }: CommandGroupProps & React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("px-2", props.className)} {...props}>
    {children}
  </div>
);
CommandGroup.displayName = "CommandGroup";

interface CommandSeparatorProps {}
const CommandSeparator = ({ className, ...props }: CommandSeparatorProps & React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("-mx-1 h-px bg-muted", className)} {...props} />
);
CommandSeparator.displayName = "CommandSeparator";

interface CommandItemProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {}
const CommandItem = React.forwardRef<HTMLButtonElement, CommandItemProps>(
  ({ className, ...props }, ref) => (
    <button ref={ref} className={cn("flex cursor-pointer items-center rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-accent focus:text-accent-foreground disabled:pointer-events-none disabled:opacity-50", className)} {...props} />
  )
);
CommandItem.displayName = "CommandItem";

interface CommandShortcutProps {}
const CommandShortcut = ({ className, ...props }: CommandShortcutProps & React.HTMLAttributes<HTMLSpanElement>) => (
  <span className={cn("ml-auto text-xs tracking-widest text-muted-foreground", className)} {...props} />
);
CommandShortcut.displayName = "CommandShortcut";

export { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandSeparator, CommandItem, CommandShortcut };
