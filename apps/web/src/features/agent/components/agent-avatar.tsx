import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { toast } from "@/hooks/use-toast";
import { initials, readableTextColor } from "@/lib/avatar-fallback";
import { cn } from "@/lib/utils";
import { BotIcon, ImageUpIcon, XIcon } from "lucide-react";
import { useRef } from "react";
import { useFormContext } from "react-hook-form";
import stc from "string-to-color";

const AVATAR_SIZE = 256;

type AgentAvatarProps = {
  avatar?: string | null;
  /** Gives the fallback initials and a color of its own, to tell agents without an avatar apart. */
  name?: string;
  className?: string;
  onClick?: () => void;
};
export function AgentAvatar({ avatar, name, className, onClick }: AgentAvatarProps) {
  const background = name && stc(name);
  return (
    <Avatar className={cn("size-9 rounded-lg after:rounded-lg", className)} onClick={onClick}>
      {avatar && <AvatarImage src={avatar} alt="" className="rounded-lg" />}
      <AvatarFallback
        className="@container rounded-lg"
        style={background ? { backgroundColor: background } : undefined}
      >
        {/* Sized against the avatar, which ranges from a chat row to a form field. */}
        {background ? (
          // Hidden from screen readers: the name is always next to it or in a label, so "EM EMS" would be read out.
          // Colored here because parents like a focused select item force a text color on their descendants.
          <span aria-hidden className="text-[40cqw] font-semibold" style={{ color: readableTextColor(background) }}>
            {initials(name)}
          </span>
        ) : (
          <BotIcon className="size-1/2" />
        )}
      </AvatarFallback>
    </Avatar>
  );
}

/** Center-crops the image to a square and shrinks it to a small data URL. */
async function toAvatarDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = AVATAR_SIZE;
  canvas
    .getContext("2d")!
    .drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      AVATAR_SIZE,
      AVATAR_SIZE,
    );
  bitmap.close();
  const webp = canvas.toDataURL("image/webp", 0.8);
  // Browsers without a WebP encoder fall back to PNG, which is too heavy.
  return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.85);
}

type AgentAvatarFieldProps = {
  name: string;
  label?: string;
  /** Gives the empty preview the initials and color of this name, as {@link AgentAvatar} does. */
  previewName?: string;
};

/** Picks an image and keeps it as a small square data URL; also the workspace picture. */
export function AgentAvatarField({ name, label = "Avatar", previewName }: AgentAvatarFieldProps) {
  const form = useFormContext();
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => {
        const onFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          try {
            field.onChange(await toAvatarDataUrl(file));
          } catch {
            toast({ title: "Could not read this image", variant: "destructive" });
          }
        };

        return (
          <FormItem className="w-24 shrink-0">
            <FormLabel>{label}</FormLabel>
            <AgentAvatar
              avatar={field.value}
              name={previewName}
              className="size-24"
              onClick={() => inputRef.current?.click()}
            />
            <FormControl>
              <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={onFile} />
            </FormControl>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-w-0 flex-1"
                onClick={() => inputRef.current?.click()}
              >
                {!field.value && <ImageUpIcon />}
                {field.value ? "Change" : "Upload"}
              </Button>
              {field.value && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${label.toLowerCase()}`}
                  onClick={() => field.onChange(null)}
                >
                  <XIcon />
                </Button>
              )}
            </div>
            <FormMessage />
          </FormItem>
        );
      }}
    />
  );
}
