import { useParams } from "react-router-dom";
import ManagedSitePage from "../components/ManagedSitePage";
export default function EventTypePage() {
  const { slug } = useParams();
  return <ManagedSitePage path={`/event-types/${slug}`} />;
}
