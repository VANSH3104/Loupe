"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"
import { HugeiconsIcon } from "@hugeicons/react"
import { CheckmarkCircle02Icon, InformationCircleIcon, Alert02Icon, MultiplicationSignCircleIcon, Loading03Icon } from "@hugeicons/core-free-icons"

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="dark"
      className="toaster group"
      icons={{
        success: (
          <HugeiconsIcon icon={CheckmarkCircle02Icon} strokeWidth={2} className="size-3.5 text-emerald-400" />
        ),
        info: (
          <HugeiconsIcon icon={InformationCircleIcon} strokeWidth={2} className="size-3.5 text-sky-400" />
        ),
        warning: (
          <HugeiconsIcon icon={Alert02Icon} strokeWidth={2} className="size-3.5 text-amber-400" />
        ),
        error: (
          <HugeiconsIcon icon={MultiplicationSignCircleIcon} strokeWidth={2} className="size-3.5 text-rose-400" />
        ),
        loading: (
          <HugeiconsIcon icon={Loading03Icon} strokeWidth={2} className="size-3.5 animate-spin text-zinc-400" />
        ),
      }}
      style={
        {
          "--normal-bg": "#12151e",
          "--normal-text": "#f2f2f4",
          "--normal-border": "#212536",
          "--border-radius": "8px",
          "--width": "280px",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "!bg-[#12151e] !text-[#f2f2f4] !border !border-[#212536] !rounded-lg !px-3 !py-2 !text-xs !shadow-lg !min-h-0 !gap-2",
          title: "!text-xs !font-medium !leading-tight",
          description: "!text-[11px] !text-zinc-400 !leading-snug",
          actionButton: "!bg-[#24252d] !text-zinc-100 !text-[11px] !px-2 !py-1 !rounded",
          cancelButton: "!bg-transparent !text-zinc-400 !text-[11px]",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
