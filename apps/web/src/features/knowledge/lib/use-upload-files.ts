import { toast } from "@/hooks/use-toast";
import { useState } from "react";

import { useCreateKnowledgeSource, useUploadKnowledgeFile } from "@snipet/client";

import { UPLOAD_DRIVER } from "./status";

import type { KnowledgeSource } from "@snipet/shared";

/**
 * Uploads files into the base's upload source, creating it on the first
 * upload: people add files to a base, they don't manage an "upload source".
 * Files go one at a time, so one too big doesn't stop the rest.
 */
export function useUploadFiles(knowledgeBaseId: string, sources: KnowledgeSource[]) {
  const { mutateAsync: createSource } = useCreateKnowledgeSource();
  const { mutateAsync: upload } = useUploadKnowledgeFile();
  const [remaining, setRemaining] = useState(0);

  const uploadFiles = async (files: File[]) => {
    if (!files.length) return;
    setRemaining(files.length);
    try {
      const source =
        sources.find((s) => s.driver === UPLOAD_DRIVER) ??
        (await createSource({ knowledgeBaseId, name: "Uploads", driver: UPLOAD_DRIVER, config: {} }));
      let uploaded = 0;
      for (const file of files) {
        // A failed file already shows its own error toast; the others carry on.
        await upload({ sourceId: source.id, file }).then(
          () => uploaded++,
          () => undefined,
        );
        setRemaining((count) => count - 1);
      }
      if (uploaded) {
        toast({
          title: uploaded === 1 ? "File added" : `${uploaded} files added`,
          description: "Indexing runs in the background; they become searchable once ready.",
        });
      }
    } finally {
      setRemaining(0);
    }
  };

  return { uploadFiles, isUploading: remaining > 0, remaining };
}
