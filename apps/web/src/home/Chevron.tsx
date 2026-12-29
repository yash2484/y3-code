import { ChevronRightIcon } from "lucide-react";

import { cn } from "../lib/utils";

export const Chevron = ({ isOpen }: { readonly isOpen: boolean }) => (
  <ChevronRightIcon
    aria-hidden
    className={cn(
      "size-3.5 transition-transform motion-reduce:transition-none",
      isOpen && "rotate-90",
    )}
  />
);
