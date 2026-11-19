import { AppHeader, PageLayout } from "@dynatrace/strato-components/layouts";
import React from "react";
import { IntlProvider, useIntl } from "react-intl";
import { Link, Route, Routes } from "react-router-dom";
import { koreanLocale } from "./components/labels";
import { Home } from "./pages/Home";
import stratoMessages from "./strato-ko.json";

export function App() {
  const { timeZone } = useIntl();
  return (
    <IntlProvider locale={koreanLocale} timeZone={timeZone} messages={stratoMessages}>
      <PageLayout>
        <PageLayout.Header>
          <AppHeader>
            <AppHeader.Navigation>
              <AppHeader.Logo as={Link} to="/" appName="Operational Data Map" />
            </AppHeader.Navigation>
          </AppHeader>
        </PageLayout.Header>
        <PageLayout.Content aria-label="서비스와 호스트 기간 비교">
          <Routes>
            <Route path="/" element={<Home />} />
          </Routes>
        </PageLayout.Content>
      </PageLayout>
    </IntlProvider>
  );
}
