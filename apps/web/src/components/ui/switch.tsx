import { Switch as SwitchPrimitive } from "@base-ui/react/switch"

import { cn } from "#/lib/utils.ts"

function Switch({
  className,
  size = "default",
  ...props
}: SwitchPrimitive.Root.Props & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch relative inline-flex shrink-0 items-center rounded-full border transition-all outline-none after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20 data-[size=default]:h-[18px] data-[size=default]:w-[32px] data-[size=sm]:h-[14px] data-[size=sm]:w-[24px] data-[checked]:bg-zinc-100 data-[checked]:border-zinc-100 data-[unchecked]:bg-[#272935] data-[unchecked]:border-[#3a3d4d] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 cursor-pointer",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block rounded-full ring-0 transition-transform group-data-[size=default]/switch:size-3.5 group-data-[size=sm]/switch:size-3 group-data-[size=default]/switch:data-[checked]:translate-x-[calc(100%-1px)] group-data-[size=sm]/switch:data-[checked]:translate-x-[calc(100%-2px)] data-[checked]:bg-[#0e0f13] group-data-[size=default]/switch:data-[unchecked]:translate-x-[1px] group-data-[size=sm]/switch:data-[unchecked]:translate-x-0 data-[unchecked]:bg-zinc-300"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
