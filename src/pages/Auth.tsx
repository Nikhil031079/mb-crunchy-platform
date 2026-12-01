import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { useBranding } from "@/hooks/use-branding";
import { UserX } from "lucide-react";
import { useCallback, useState } from "react";
import { useNavigate } from "react-router";

// ============================================================================
// Types
// ============================================================================

interface AuthProps {
  redirectAfterAuth?: string;
}

// ============================================================================
// Component
// ============================================================================

function Auth({ redirectAfterAuth }: AuthProps = {}) {
  const navigate = useNavigate();
  const { siteName, logo } = useBranding();

  // Step management - only guest checkout available for now
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ============================================================================
  // Handlers
  // ============================================================================

  const handleGuestLogin = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      // Guest checkout does not require authentication.
      // The orders.create mutation identifies guests via phone number.
      // Just navigate to the requested destination.
      navigate(redirectAfterAuth || "/");
    } catch (err) {
      setError(
        `Navigation failed: ${err instanceof Error ? err.message : "Unknown error"}`,
      );
    } finally {
      setIsLoading(false);
    }
  }, [navigate, redirectAfterAuth]);

  // ============================================================================
  // Render: Guest Only
  // ============================================================================

  return (
    <div className="min-h-screen culinary-canvas flex items-center justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-md">
        <div className="text-center mb-6 sm:mb-8">
          <div className="flex justify-center">
            <span className="glass-tier-2 mb-4 flex h-16 w-16 items-center justify-center rounded-2xl">
              <img
                src={logo || "/logo.svg"}
                alt={siteName}
                width={40}
                height={40}
                className="rounded-lg"
              />
            </span>
          </div>
          <h1 className="font-culinary-heading text-2xl font-bold tracking-tight sm:text-3xl">
            {siteName}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Welcome to the storefront
          </p>
        </div>

        <Card className="rounded-3xl glass-tier-1">
          <CardHeader className="text-center pb-2">
            <CardTitle className="font-culinary-heading text-xl font-bold tracking-tight">
              Welcome
            </CardTitle>
            <CardDescription>
              Continue as a guest or login to your account
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-3 p-5 sm:p-6">
            <div className="space-y-2">
              <p className="text-center text-sm text-muted-foreground">
                Continue as guest or login with phone number
              </p>
              <p className="text-center text-xs text-muted-foreground/70">
                Account features (saved addresses, order history) coming soon.
              </p>
            </div>

            <Button
              variant="ghost"
              className="h-11 w-full"
              onClick={handleGuestLogin}
              disabled={isLoading}
            >
              <UserX className="mr-2 h-4 w-4" />
              Continue as Guest
            </Button>

            {error && (
              <p
                className="rounded-xl border border-destructive/20 bg-destructive/5 px-3 py-2 text-center text-sm text-destructive"
                role="alert"
              >
                {error}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function AuthPage(props: AuthProps) {
  return <Auth {...props} />;
}
