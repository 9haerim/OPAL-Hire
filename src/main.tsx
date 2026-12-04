import React from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import App from "./App";
import Hero from "./Hero";
import "./styles/tokens.css";
import "./styles/app.css";

// 앱 내부 이동과 뒤로 가기를 차단할 수 있는 라우터 사용.
const router = createBrowserRouter([
  { path: "/", element: <Hero /> },
  {
    path: "*",
    element: <App />,
    errorElement: (
      <main style={{ padding: 32 }}>
        <h1>화면을 불러오지 못했습니다</h1>
        <p>새로고침 후 다시 확인해 주세요.</p>
        <a href="/jobs">공고 목록으로 이동</a>
      </main>
    ),
  },
]);

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
);
