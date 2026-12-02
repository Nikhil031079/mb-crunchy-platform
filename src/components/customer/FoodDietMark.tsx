import { cn } from "@/lib/utils";

export function FoodDietMark({ diet }: { diet?: "veg" | "non-veg" }) {
  if (!diet) return null;

  return (
    <span role="img" aria-label={diet === "veg" ? "Vegetarian" : "Non-vegetarian"}
      className={cn("inline-flex size-4 shrink-0 items-center justify-center rounded-[2px] border bg-white",
        diet === "veg" ? "border-green-700" : "border-[#804018]")}>
      {diet === "veg" ? <span className="size-2 rounded-full bg-green-700" /> :
        <span className="size-2 bg-[#804018] [clip-path:polygon(50%_0,0_100%,100%_100%)]" />}
    </span>
  );
}
