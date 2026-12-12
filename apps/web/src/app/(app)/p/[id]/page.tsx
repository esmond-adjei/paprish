import { PaperPage } from "./PaperPage";

export default async function Paper({ params }: PageProps<"/p/[id]">) {
  const { id } = await params;
  return <PaperPage key={id} id={id} />;
}
