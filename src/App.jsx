import { BrowserRouter, Routes, Route } from "react-router-dom";
import Navbar from "./components/Navbar";
import Dashboard from "./pages/Dashboard";
import FileComplaint from "./pages/FileComplaint";
import InspectorAssessment from "./pages/InspectorAssessment";
import RiskAnalysis from "./pages/RiskAnalysis";

export default function App() {
  return (
    <BrowserRouter>
      <Navbar />
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/complaint" element={<FileComplaint />} />
        <Route path="/inspector" element={<InspectorAssessment />} />
        <Route path="/map" element={<RiskAnalysis />} />
      </Routes>
    </BrowserRouter>
  );
}