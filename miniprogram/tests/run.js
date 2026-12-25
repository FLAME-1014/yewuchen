var testFiles = [
  require('./journal.test'),
  require('./shopping-cooking.test'),
  require('./catalog-discovery.test'),
  require('./trends-today.test'),
  require('./quick-meal.test'),
  require('./meal-media.test'),
  require('./state.test')
];
var passed = 0;
var failed = 0;
var failures = [];
(async function () {
  for (var suiteIndex = 0; suiteIndex < testFiles.length; suiteIndex++) {
    for (var caseIndex = 0; caseIndex < testFiles[suiteIndex].length; caseIndex++) {
      var item = testFiles[suiteIndex][caseIndex];
      try {
        await item.run();
        passed++;
        console.log('PASS ' + item.name);
      } catch (error) {
        failed++;
        failures.push(item.name + ': ' + (error && error.message ? error.message : String(error)));
        console.error('FAIL ' + failures[failures.length - 1]);
      }
    }
  }
  console.log('RESULT ' + passed + ' passed, ' + failed + ' failed');
  if (failed) { process.exitCode = 1; }
})();
