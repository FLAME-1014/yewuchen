import journalTests from './Journal.test';
import localUnitTest from './LocalUnit.test';

export default function testsuite() {
  localUnitTest();
  journalTests();
}