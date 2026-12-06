import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import Navbar from "./components/Navbar";
import RequireInspector from "./components/RequireInspector";
import Dashboard from "./pages/Dashboard";
import FileComplaint from "./pages/FileComplaint";
import InspectorAssessment from "./pages/InspectorAssessment";
import RiskAnalysis from "./pages/RiskAnalysis";
import MyReports from "./pages/MyReports";
import CommunityReports from "./pages/CommunityReports";
import Login from "./pages/Login";
import AuthorityReport from "./pages/AuthorityReport";

function AuthBanner() {
  const { authError } = useAuth();
  if (!authError) return null;
  return (
    <div style={{ background: "#fee2e2", color: "#991b1b", padding: "8px 24px", fontSize: 14 }}>{authError}</div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Navbar />
        <AuthBanner />
        <Routes>
          {/* Public: everyone can view the map and report problems */}
          <Route path="/" element={<RiskAnalysis />} />
          <Route path="/reports" element={<CommunityReports />} />
          <Route path="/complaint" element={<FileComplaint />} />
          <Route path="/my-reports" element={<MyReports />} />
          <Route path="/login" element={<Login />} />

          {/* Inspector only */}
          <Route path="/dashboard" element={<RequireInspector redirectTo="/dashboard"><Dashboard /></RequireInspector>} />
          <Route path="/report" element={<RequireInspector redirectTo="/report"><AuthorityReport /></RequireInspector>} />
          <Route path="/inspector" element={<RequireInspector redirectTo="/inspector"><InspectorAssessment /></RequireInspector>} />

          <Route path="/map" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}