// Node 24: run actual ArkTS controller methods with in-memory platform adapters.
// This covers draft ownership and request ordering, not ArkUI rendering or the picker.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const ets = join(__dirname, '../entry/src/main/ets');
function controller(file, names, adapters) {
  const source = readFileSync(join(ets, file), 'utf8');
  const methods = names.map(name => {
    const start = source.search(new RegExp(`^  (?:private )?(?:async )?${name}\\(`, 'm'));
    assert.notEqual(start, -1, `Missing method: ${name}`);
    const end = source.indexOf('\n  }', start);
    assert.notEqual(end, -1, `Missing method end: ${name}`);
    return source.slice(start, end + 4);
  });
  return runInNewContext(stripTypeScriptTypes(`class Controller {\n${methods.join('\n')}\n}\nnew Controller()`),
    { Error, Date, JSON, ...adapters });
}

function setup() {
  const deleted = [], dialogs = [], calls = [];
  const oldPhoto = pixel('old'), photo = pixel('chosen');
  const file = { path: '/cache/chosen.jpg', filename: 'chosen.jpg', data: new ArrayBuffer(4) };
  const record = { id: 'recipe-a', name: '原菜名', photo: { updatedAt: 'before' } };
  const repository = {
    sessionState: () => ({ phase: 'signed-in', user: { id: 'owner-a', username: 'alice' },
      expiresAt: new Date(Date.now() + 60000).toISOString() }),
    serviceAddress: () => 'https://one.example',
    createMyRecipe: async input => { calls.push('create'); return { ...record, ...input }; },
    updateMyRecipe: async (id, input) => { calls.push('update'); return { ...record, ...input }; },
    saveConfirmedRecipe: async input => { calls.push('confirm-import'); return { ...record, ...input }; },
    uploadPhoto: async (id, upload) => {
      assert.equal(deleted.includes(upload.path), false, 'upload file must still exist');
      calls.push('upload'); return { ...record, photo: { updatedAt: 'after' } };
    },
    deletePhoto: async () => { calls.push('delete-photo'); return { ...record, photo: null }; },
  };
  const subject = controller('pages/Settings.ets', [
    'cleanupPhoto', 'replacePhotoFile', 'clearCandidate', 'clearPhotoDraft',
    'openRecipePhotoManager', 'requestRemovePhoto', 'cancelPhoto', 'finishPhotoCancel',
    'applyPhoto', 'persistPhoto', 'savePrivateRecipe', 'isRecipeSection', 'refreshAccount',
    'recipeDraftSnapshot', 'recipeDraftDirty', 'askDiscardRecipeEdits', 'leaveRecipeEditor',
    'openImportDraftEditor', 'saveEditedImportPreview',
  ], { accountRepository: repository, $r: value => value,
    removeRecipePhotoFile: (context, removed) => deleted.push(removed.path),
    confirmedPrivateRecipeInput: draft => ({ ...draft }),
  });
  Object.assign(subject, {
    busy: false, alive: true, signedIn: true, appContext: {}, activeSection: 'recipe-edit',
    photoReturn: 'recipe-edit', selectedRecipe: record, selectedPhoto: oldPhoto, originalPhoto: oldPhoto,
    candidateRemoved: false, candidateName: '', recipePhotoRemoved: false,
    photoBaseRemoved: false, recipePhotoLoading: false, recipeEditMode: 'edit',
    editName: '新菜名', editCategory: '家常菜', editServings: '1', editMinutes: '20',
    editIngredientRows: [{ name: '盐', quantity: 1, unit: '克' }], quantityTexts: ['1'], editStepRows: [],
    privateRecipeError: '', privateRecipePhotoError: '', noticeText: '',
    privateRecipesLoaded: true, privateRecipeLimitReached: false, privateRecipes: [record],
    privateOwner: JSON.stringify(['https://one.example', 'owner-a']), listRevision: 0, photoRevision: 0,
    getUIContext: () => ({ showAlertDialog: dialog => dialogs.push(dialog) }),
    upsertRecipe: saved => { subject.privateRecipes = [saved]; },
    currentPrivateInput: () => ({ name: subject.editName }), validatePrivateInput: () => {},
    reportPrivateRecipeError: error => { subject.privateRecipeError = error.message; },
    openRecipe: saved => { subject.selectedRecipe = saved; subject.activeSection = 'recipe-detail'; },
    loadPhotoPreview: () => {},
  });
  function choose() {
    Object.assign(subject, { candidateFile: file, candidatePhoto: photo, candidateName: file.filename,
      candidateRemoved: false });
  }
  return { subject, repository, file, photo, oldPhoto, deleted, dialogs, calls, choose };
}

function pixel(name) {
  return { name, released: 0, release() { this.released++; return Promise.resolve(); } };
}

test('accepting an edit photo keeps its file and pixels alive until recipe save', async () => {
  const f = setup();
  f.subject.openRecipePhotoManager(); f.choose();
  await f.subject.applyPhoto();
  assert.equal(f.subject.activeSection, 'recipe-edit');
  assert.equal(f.subject.photoFile, f.file);
  assert.equal(f.subject.selectedPhoto, f.photo);
  assert.equal(f.subject.candidateFile, undefined);
  assert.equal(f.subject.editName, '新菜名');
  assert.deepEqual(f.deleted, []);
  assert.deepEqual(f.calls, []);
  assert.equal(f.photo.released, 0);
  await f.subject.savePrivateRecipe();
  assert.deepEqual(f.calls, ['update', 'upload']);
  assert.deepEqual(f.deleted, [f.file.path]);
  assert.equal(f.subject.selectedPhoto, f.photo);
  assert.equal(f.photo.released, 0);
});

test('discarding a new photo preserves the earlier staged photo and text', async () => {
  const f = setup();
  f.subject.photoFile = f.file; f.subject.selectedPhoto = f.photo;
  f.subject.openRecipePhotoManager();
  const otherFile = { path: '/cache/other.jpg', filename: 'other.jpg' }, otherPixel = pixel('other');
  Object.assign(f.subject, { candidateFile: otherFile, candidatePhoto: otherPixel, candidateName: 'other.jpg' });
  f.subject.cancelPhoto();
  assert.equal(f.dialogs.length, 1);
  assert.equal(f.subject.activeSection, 'photo-preview');
  f.dialogs[0].secondaryButton.action();
  assert.equal(f.subject.photoFile, f.file);
  assert.equal(f.subject.selectedPhoto, f.photo);
  assert.equal(f.subject.editName, '新菜名');
  assert.deepEqual(f.deleted, [otherFile.path]);
  assert.equal(otherPixel.released, 1);
  assert.equal(f.photo.released, 0);
  assert.deepEqual(f.calls, []);
});

test('confirmed photo removal in the editor waits for recipe save', async () => {
  const f = setup();
  f.subject.openRecipePhotoManager(); f.subject.requestRemovePhoto();
  assert.deepEqual(f.calls, []);
  f.dialogs[0].secondaryButton.action();
  await f.subject.applyPhoto();
  assert.equal(f.subject.recipePhotoRemoved, true);
  assert.equal(f.subject.selectedPhoto, undefined);
  assert.deepEqual(f.calls, []);
  await f.subject.savePrivateRecipe();
  assert.deepEqual(f.calls, ['update', 'delete-photo']);
  assert.equal(f.subject.activeSection, 'recipe-detail');
});

test('discarding an editor with a staged photo removal keeps the account photo', async () => {
  const f = setup();
  f.subject.recipeDraftBase = f.subject.recipeDraftSnapshot();
  f.subject.openRecipePhotoManager(); f.subject.requestRemovePhoto();
  f.dialogs[0].secondaryButton.action(); await f.subject.applyPhoto();
  f.subject.askDiscardRecipeEdits('recipe-detail');
  assert.equal(f.dialogs.length, 2);
  f.dialogs[1].secondaryButton.action();
  assert.equal(f.subject.selectedPhoto, f.oldPhoto);
  assert.equal(f.subject.selectedRecipe.photo.updatedAt, 'before');
  assert.deepEqual(f.calls, []);
});

test('photo failure after create retries only the photo and retains the chosen file', async () => {
  const f = setup();
  f.subject.recipeEditMode = 'new'; f.subject.selectedRecipe = undefined;
  f.subject.openRecipePhotoManager(); f.choose(); await f.subject.applyPhoto();
  const upload = f.repository.uploadPhoto;
  f.repository.uploadPhoto = async () => { f.calls.push('failed-upload'); throw new Error('offline'); };
  await f.subject.savePrivateRecipe();
  assert.deepEqual(f.calls, ['create', 'failed-upload']);
  assert.equal(f.subject.activeSection, 'photo-preview');
  assert.equal(f.subject.candidateFile, f.file);
  assert.equal(f.subject.editName, '新菜名');
  assert.deepEqual(f.deleted, []);
  assert.equal(f.photo.released, 0);
  f.repository.uploadPhoto = upload;
  await f.subject.applyPhoto();
  assert.deepEqual(f.calls, ['create', 'failed-upload', 'upload']);
  assert.equal(f.subject.activeSection, 'recipe-detail');
  assert.deepEqual(f.deleted, [f.file.path]);
  assert.equal(f.photo.released, 0);
});

test('photo upload remains busy and retains candidates until the response succeeds', async () => {
  const f = setup(); let complete;
  f.subject.activeSection = 'recipe-detail'; f.subject.openRecipePhotoManager(); f.choose();
  f.repository.uploadPhoto = () => new Promise(resolve => { complete = resolve; });
  const uploading = f.subject.applyPhoto();
  assert.equal(f.subject.busy, true);
  assert.deepEqual(f.deleted, []);
  assert.equal(f.photo.released, 0);
  await f.subject.applyPhoto(); // Ignore repeated confirm while request is pending.
  complete({ ...f.subject.selectedRecipe, photo: { updatedAt: 'after' } }); await uploading;
  assert.equal(f.subject.busy, false);
  assert.equal(f.subject.selectedPhoto, f.photo);
  assert.equal(f.photo.released, 0);
  assert.deepEqual(f.deleted, [f.file.path]);
});

test('import edits return to preview without a create until explicit confirmation', async () => {
  const f = setup();
  const draft = { name: '导入原名', source: { url: 'https://example.org/recipe' } };
  f.subject.draft = draft; f.subject.activeSection = 'recipe-preview';
  f.subject.startEditor = (mode, input, parent) => {
    f.subject.recipeEditMode = mode; f.subject.activeSection = 'recipe-edit';
    f.subject.recipeReturnSection = parent; f.subject.editName = input.name;
  };
  f.subject.openImportDraftEditor();
  f.subject.editName = '核对后的菜名';
  f.subject.applyDraftEdits = () => ({ ...draft, name: f.subject.editName });
  f.subject.saveEditedImportPreview();
  assert.equal(f.subject.activeSection, 'recipe-preview');
  assert.equal(f.subject.draft.name, '核对后的菜名');
  assert.deepEqual(f.calls, []);
  await f.subject.savePrivateRecipe();
  assert.deepEqual(f.calls, ['confirm-import']);
});

test('changing service address isolates a draft even when both servers reuse a user id', () => {
  const f = setup(); f.subject.recipeAuthReturn = 'recipe-edit';
  f.subject.recipeEditMode = 'edit'; f.subject.draft = { name: '旧服务私有草稿' };
  f.repository.serviceAddress = () => 'https://two.example';
  f.subject.refreshAccount();
  assert.equal(f.subject.activeSection, 'recipes');
  assert.equal(f.subject.recipeEditMode, '');
  assert.equal(f.subject.draft, undefined);
  assert.equal(f.subject.selectedRecipe, undefined);
  assert.equal(f.subject.recipeAuthReturn, '');
});

function account(from) {
  const navigation = [];
  const repository = { register: async () => {}, login: async () => {} };
  const subject = controller('pages/Account.ets', ['aboutToAppear', 'returnToSource', 'submit'], {
    accountRepository: repository, accountFieldError: () => undefined,
  });
  Object.assign(subject, { busy: false, username: 'sample', password: 'password', confirm: 'password', invite: '',
    register: false, clearSecrets: () => {}, clearError: () => {}, applySession: () => true,
    getUIContext: () => ({ getFocusController: () => ({ clearFocus() {} }),
      getRouter: () => ({ getParams: () => ({ from }), back: () => navigation.push('back'),
        replaceUrl: () => navigation.push('replace') }) }),
  });
  subject.aboutToAppear(); return { subject, navigation };
}

test('login, registration and cancel all return to the existing source page', async () => {
  for (const register of [false, true]) {
    const f = account('recipe-auth'); f.subject.register = register;
    await f.subject.submit();
    assert.deepEqual(f.navigation, ['back']);
    f.subject.returnToSource();
    assert.deepEqual(f.navigation, ['back', 'back']);
  }
});

test('only an explicit welcome source uses welcome return labels', () => {
  for (const from of ['recipe-auth', 'recipe-edit', 'photo-preview', 'sync', 'settings']) {
    assert.notEqual(account(from).subject.returnSection, 'welcome');
  }
  assert.equal(account('welcome').subject.returnSection, 'welcome');
});
