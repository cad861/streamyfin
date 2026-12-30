import { Platform } from "react-native";
import { RequestsPage } from "@/components/requests/RequestsPage";
import { TVRequestsPage } from "@/components/requests/TVRequestsPage";

// Covered by components/requests/RequestsPage.test.tsx.
export default function RequestsScreen() {
  return Platform.isTV ? <TVRequestsPage /> : <RequestsPage />;
}
