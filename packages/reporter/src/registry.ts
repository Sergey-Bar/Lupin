import type { ReportFormatId } from '@lupin/shared-contracts';
import type { ProducerAdapter } from './adapter.js';
import { allureResultsAdapter } from './adapters/allure-results.js';
import { artilleryJsonAdapter } from './adapters/artillery-json.js';
import { backstopJsonAdapter } from './adapters/backstop-json.js';
import { axeJsonAdapter } from './adapters/axe-json.js';
import { ctrfJsonAdapter } from './adapters/ctrf-json.js';
import { cucumberJsonAdapter } from './adapters/cucumber-json.js';
import { goTestJsonAdapter } from './adapters/go-test-json.js';
import { jestJsonAdapter } from './adapters/jest-json.js';
import { junitXmlAdapter } from './adapters/junit-xml.js';
import { K6_JSON_ADAPTER } from './adapters/k6-json.js';
import { legacyUploadAdapter } from './adapters/legacy-upload.js';
import { gatlingLogAdapter } from './adapters/gatling-log.js';
import { jmeterXmlAdapter } from './adapters/jmeter-xml.js';
import { lighthouseJsonAdapter } from './adapters/lighthouse-json.js';
import { locustCsvAdapter } from './adapters/locust-csv.js';
import { mochawesomeJsonAdapter } from './adapters/mochawesome-json.js';
import { newmanJsonAdapter } from './adapters/newman-json.js';
import { pa11yJsonAdapter } from './adapters/pa11y-json.js';
import { nunitXmlAdapter } from './adapters/nunit-xml.js';
import { playwrightJsonAdapter } from './adapters/playwright-json.js';
import { pytestJsonAdapter } from './adapters/pytest-json.js';
import { robotXmlAdapter } from './adapters/robot-xml.js';
import { sarifJsonAdapter } from './adapters/sarif-json.js';
import { trxXmlAdapter } from './adapters/trx-xml.js';
import { vitestJsonAdapter } from './adapters/vitest-json.js';
import { xunitXmlAdapter } from './adapters/xunit-xml.js';
import { ZAP_XML_ADAPTER } from './adapters/zap-xml.js';

/**
 * The one result-adapter table.
 *
 * The upload door and the recipe executor both read it, so the format a report declares and
 * the parser that reads it cannot disagree between the two paths. The record is keyed by
 * `ReportFormatId`, which makes a format without an adapter a compile error rather than a
 * document routed to whichever branch happened to come last.
 */
export const RESULT_ADAPTERS: Readonly<Record<ReportFormatId, ProducerAdapter>> = {
  'junit-xml': junitXmlAdapter,
  'playwright-json': playwrightJsonAdapter,
  'k6-json': K6_JSON_ADAPTER,
  'zap-xml': ZAP_XML_ADAPTER,
  'sarif-json': sarifJsonAdapter,
  'axe-json': axeJsonAdapter,
  'pa11y-json': pa11yJsonAdapter,
  'jmeter-xml': jmeterXmlAdapter,
  'artillery-json': artilleryJsonAdapter,
  'locust-csv': locustCsvAdapter,
  'backstop-json': backstopJsonAdapter,
  'gatling-log': gatlingLogAdapter,
  'allure-results': allureResultsAdapter,
  'ctrf-json': ctrfJsonAdapter,
  'jest-json': jestJsonAdapter,
  'vitest-json': vitestJsonAdapter,
  'pytest-json': pytestJsonAdapter,
  'mochawesome-json': mochawesomeJsonAdapter,
  'trx-xml': trxXmlAdapter,
  'nunit-xml': nunitXmlAdapter,
  'xunit-xml': xunitXmlAdapter,
  'robot-xml': robotXmlAdapter,
  'cucumber-json': cucumberJsonAdapter,
  'go-test-json': goTestJsonAdapter,
  'newman-json': newmanJsonAdapter,
  'lighthouse-json': lighthouseJsonAdapter,
  'legacy-upload': legacyUploadAdapter,
};

/** The adapter for a canonical format id. */
export function adapterForFormat(id: ReportFormatId): ProducerAdapter {
  return RESULT_ADAPTERS[id];
}
