import { createFileRoute } from "@tanstack/react-router";

import { HomePage } from "../home/HomePage";

export const Route = createFileRoute("/_chat/home")({
  component: HomePage,
});
