import journalTests from './Journal.test';
import localUnitTest from './LocalUnit.test';
import cookingReviewTests from './CookingReview.test';

export default function testsuite() {
  localUnitTest();
  journalTests();
  cookingReviewTests();
}
