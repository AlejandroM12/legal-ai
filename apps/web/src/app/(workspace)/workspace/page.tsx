import { Suspense } from "react";
import { Workspace } from "@/components/workspace/workspace";

export const metadata = { title: "Espacio de trabajo" };

export default function WorkspacePage() {
  return (
    <Suspense fallback={null}>
      <Workspace />
    </Suspense>
  );
}
