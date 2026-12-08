import { common } from '@kit.AbilityKit';
import { fileUri } from '@kit.CoreFileKit';
import { uniformTypeDescriptor as utd } from '@kit.ArkData';
import { systemShare } from '@kit.ShareKit';
import { util } from '@kit.ArkTS';
import { RecipePhotoFile, savePrivatePhotoForSharing } from './RecipePhoto';
import { PrivateRecipeRecord, PrivateRecipeStep } from '../model/RecipeImportDraft';

const MAX_RECIPE_SHARE_TEXT_BYTES: number = 180 * 1024;

function validateText(text: string): void {
  if (!text.trim()) { throw new Error('分享内容不能为空'); }
  const bytes = util.TextEncoder.create('utf-8').encodeInto(text);
  if (bytes.byteLength > MAX_RECIPE_SHARE_TEXT_BYTES) { throw new Error('分享文字过长，请删减后重试'); }
}

async function showSharePanel(context: common.UIAbilityContext, data: systemShare.SharedData,
  image: boolean): Promise<void> {
  const controller = new systemShare.ShareController(data);
  await controller.show(context, {
    selectionMode: systemShare.SelectionMode.SINGLE,
    previewMode: image ? systemShare.SharePreviewMode.DETAIL : systemShare.SharePreviewMode.DEFAULT
  });
}

export async function shareRecipeText(context: common.UIAbilityContext, text: string, title: string): Promise<void> {
  validateText(text);
  const shareTitle = title.trim().slice(0, 120) || '菜谱分享';
  const data = new systemShare.SharedData({ utd: utd.UniformDataType.TEXT, content: text,
    title: shareTitle, description: '来自一人食菜谱' });
  await showSharePanel(context, data, false);
}

function formatRecipeText(recipe: PrivateRecipeRecord): string {
  const lines: string[] = [recipe.name.trim()];
  if (recipe.category) { lines.push(`分类：${recipe.category}`); }
  if (recipe.servings !== null) { lines.push(`基准份数：${recipe.servings}`); }
  if (recipe.timeMinutes !== null) { lines.push(`用时：${recipe.timeMinutes} 分钟`); }
  lines.push('', '食材');
  for (const ingredient of recipe.ingredients) {
    if (!ingredient.pending && ingredient.quantity !== null && ingredient.unit !== null) {
      lines.push(`${ingredient.name} ${ingredient.quantity}${ingredient.unit}`);
    } else if (ingredient.pending && ingredient.raw && ingredient.raw.trim()) {
      lines.push(ingredient.raw.trim());
    } else {
      throw new Error(`请先确认“${ingredient.name}”的用量`);
    }
  }
  lines.push('', '步骤');
  recipe.steps.forEach((step: PrivateRecipeStep, index: number): void => {
    if (step.section) { lines.push(step.section); }
    lines.push(`${index + 1}. ${step.text}`);
  });
  if (recipe.source?.url) {
    lines.push('', '来源：' + (recipe.source.title ? recipe.source.title + '\n' : '') + recipe.source.url);
  }
  return lines.join('\n');
}

export async function shareStructuredRecipe(context: common.UIAbilityContext, recipe: PrivateRecipeRecord,
  photo?: RecipePhotoFile): Promise<void> {
  const text = formatRecipeText(recipe);
  validateText(text);
  const title = recipe.name.trim().slice(0, 120) || '菜谱分享';
  const cleanPhoto: RecipePhotoFile | undefined = photo ? await savePrivatePhotoForSharing(context, photo.data, photo.mime) : undefined;
  const photoUri = cleanPhoto ? fileUri.getUriFromPath(cleanPhoto.path) : '';
  const textRecord: systemShare.SharedRecord = { utd: utd.UniformDataType.TEXT, content: text, title: title,
    description: '来自一人食菜谱' };
  if (photoUri) { textRecord.thumbnailUri = photoUri; }
  const data = new systemShare.SharedData(textRecord);
  if (cleanPhoto && photoUri) {
    const extension = cleanPhoto.mime === 'image/jpeg' ? '.jpg' : cleanPhoto.mime === 'image/png' ? '.png' :
      cleanPhoto.mime === 'image/webp' ? '.webp' : '';
    if (!extension) { throw new Error('照片格式无效'); }
    data.addRecord({ utd: utd.getUniformDataTypeByFilenameExtension(extension, utd.UniformDataType.IMAGE),
      uri: photoUri, title: title, label: '成品照' });
  }
  await showSharePanel(context, data, cleanPhoto !== undefined);
}

export async function shareRecipePhoto(context: common.UIAbilityContext, photo: RecipePhotoFile,
  recipeName: string, description: string = ''): Promise<void> {
  const cleanPhoto = await savePrivatePhotoForSharing(context, photo.data, photo.mime);
  let extension = '';
  if (cleanPhoto.mime === 'image/jpeg') { extension = '.jpg'; }
  else if (cleanPhoto.mime === 'image/png') { extension = '.png'; }
  else if (cleanPhoto.mime === 'image/webp') { extension = '.webp'; }
  else { throw new Error('照片格式无效'); }
  const type = utd.getUniformDataTypeByFilenameExtension(extension, utd.UniformDataType.IMAGE);
  const data = new systemShare.SharedData({ utd: type, uri: fileUri.getUriFromPath(cleanPhoto.path),
    title: recipeName.trim().slice(0, 120), description: description.trim().slice(0, 240) });
  await showSharePanel(context, data, true);
}
