import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../config/environment';

export interface TestCaseData {
  name?: string;
  lastName?: string;
  expectedDashboard?: string;
  expectedUrl?: string;
  [key: string]: string | undefined;
}

function loadAllTestData(config: AppConfig): Record<string, TestCaseData> {
  const filePath = path.resolve(__dirname, '../../test-data', `testdata_${config.name}.json`);
  console.log(`Loading test data for environment: ${config.name}`);
  console.log(`Loading test data JSON: ${filePath}`);
  const testData = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, TestCaseData>;

  if (Object.keys(testData).length === 0) {
    throw new Error(`No test cases found in testdata_${config.name}.json`);
  }

  return testData;
}

export function loadTestCaseData(config: AppConfig, testCaseKey: string): TestCaseData {
  const testCase = loadAllTestData(config)[testCaseKey];
  if (!testCase || Object.keys(testCase).length === 0) {
    throw new Error(`Test case ${testCaseKey} was not found or is empty for environment ${config.name}`);
  }
  return testCase;
}
