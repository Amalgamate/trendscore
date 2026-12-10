import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority"
import { Loader2 } from "lucide-react"
import { cn } from "../../utils/cn"

/**
 * THE BUTTON SIZE SCALE
 *
 * Four sizes, one per role. Before this existed the app had ~40 hand-rolled
 * heights (h-6 through h-12) and a "small" button on the Planner page bar was
 * h-7 / 11px — two sizes below anything else on screen, which is what made it
 * read as a stray chip rather than a control.
 *
 *   xs    h-7  / 11px   icon-only affordances in dense rows (row menus,
 *                       inline clear, stepper +/-). Never carries a label.
 *   sm    h-8  / 12px   secondary actions inside a toolbar or card header.
 *   md    h-10 / 14px   THE DEFAULT. Every primary action on a page.
 *   lg    h-11 / 14px   the single primary action of a focused form.
 *
 * Rules that keep the scale honest:
 *   • `md` is the default and the only size a page-level primary action uses.
 *   • Nothing below h-8 takes a text label. If it needs a label, it is `sm`.
 *   • Heights are fixed (not `py-*`), so a row of buttons cannot go ragged
 *     when one of them swaps its label for "Saving…".
 *   • Square corners: `rounded-[4px]`, matching --radius. The old `rounded-md`
 *     / `rounded-lg` here resolved to 6px/8px and broke the app-wide rule.
 *
 * LOADING STATE
 *
 * `loading` swaps the leading icon for a spinner, sets `aria-busy`, blocks
 * clicks and keeps the label — the width stays put because the height and
 * horizontal padding are fixed and the icon slot is the same size. Pass
 * `loadingLabel` when the verb changes ("Save" → "Saving…"); otherwise the
 * label is left alone so the button does not reflow.
 */
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[4px] font-semibold ring-offset-white transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-purple focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-brand-purple text-white hover:bg-brand-purple/90 border border-brand-purple/30",
        destructive: "bg-rose-600 text-white hover:bg-rose-700 border border-rose-600/30",
        outline: "border border-brand-purple text-brand-purple hover:bg-brand-purple/5 active:bg-brand-purple/10",
        secondary: "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50",
        ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
        link: "text-brand-purple underline-offset-4 hover:underline",
      },
      size: {
        /* Icon-only. Label-free by contract. */
        xs: "h-7 w-7 text-[11px] [&_svg]:size-3.5",
        sm: "h-8 px-3 text-xs [&_svg]:size-4",
        default: "h-10 px-4 text-sm [&_svg]:size-4",
        md: "h-10 px-4 text-sm [&_svg]:size-4",
        lg: "h-11 px-6 text-sm [&_svg]:size-4",
        icon: "h-10 w-10 [&_svg]:size-4",
        "icon-sm": "h-8 w-8 [&_svg]:size-4",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

const Button = React.forwardRef(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      loading = false,
      loadingLabel,
      disabled,
      children,
      ...props
    },
    ref
  ) => {
    const Comp = asChild ? Slot : "button"
    // `asChild` clones its child, so it cannot also inject a spinner — the
    // caller owns the child's content in that case.
    const showSpinner = loading && !asChild
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {showSpinner && <Loader2 className="animate-spin" aria-hidden="true" />}
        {showSpinner && loadingLabel ? loadingLabel : children}
      </Comp>
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
