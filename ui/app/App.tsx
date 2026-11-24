import React from "react";
import { IntlProvider, useIntl } from "react-intl";
import { Route, Routes } from "react-router-dom";
import { koreanLocale } from "./components/labels";
import { Home } from "./pages/Home";
import stratoMessages from "./strato-ko.json";

export function App() {
  const { timeZone } = useIntl();
  return (
    <IntlProvider locale={koreanLocale} timeZone={timeZone} messages={stratoMessages}>
      <Routes>
        <Route path="/" element={<Home />} />
      </Routes>
    </IntlProvider>
  );
}
