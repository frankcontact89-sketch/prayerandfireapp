import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Index from "./pages/IndexWithCommunity";
import ResetPassword from "./pages/ResetPassword";
import Community from "./pages/CommunityV2";

import { AppLanguageProvider } from "@/lib/app-language";
import PrayerCallProvider from "./components/community/PrayerCallProvider";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AppLanguageProvider><PrayerCallProvider><Routes>
          <Route path="/" element={<Index />} />
          <Route path="/community" element={<Community />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="*" element={<Index />} />
        </Routes></PrayerCallProvider></AppLanguageProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;