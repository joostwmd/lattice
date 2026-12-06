import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

// shadcn registry components call this utility with a variadic class list.
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
