import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { checkStudioAccess } from "./studio.functions";

/** Staff / compliance flags for the signed-in user, checked on the server. */
export function useStudioAccess() {
  const { session } = useAuth();
  const token = session?.access_token ?? "";
  return useQuery({
    queryKey: ["studio-access", token],
    enabled: Boolean(token),
    staleTime: 5 * 60_000,
    queryFn: () => checkStudioAccess({ data: { accessToken: token } }),
  });
}
