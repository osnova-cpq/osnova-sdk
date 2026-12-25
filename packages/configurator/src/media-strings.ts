// The sentences of the picture and drawing panel, in English and Ukrainian (rule 277). Only media.js imports this file, so a catalog
// without pictures and drawings never downloads them. The wording is the storefront's for the same thing.
import type { Lang } from './strings'

export interface MediaStrings {
  product: string
  picture: string
  pictureFailed: string
  views: string
  drawing: string
  drawingPending: string
  drawingIncomplete: string
  drawingInvalid: string
  drawingAbsent: string
  drawingFailed: string
  minimiseLabel: string
  showLabel: string
  enlargePicture: string
  enlargeDrawing: string
  download: string
  downloadPicture: string
  downloadSvg: string
  downloadPng: string
  downloadFailed: string
  close: string
  zoomIn: string
  zoomOut: string
  zoomReset: string
}

const en: MediaStrings = {
  product: 'Product view',
  picture: 'Picture',
  pictureFailed: 'The picture could not be shown.',
  views: 'Views',
  drawing: 'Drawing',
  drawingPending: 'The drawing appears once the configuration is complete.',
  drawingIncomplete: 'Answer the remaining questions to see the drawing.',
  drawingInvalid: 'This combination of choices cannot be drawn. Change a choice to see the drawing.',
  drawingAbsent: 'This view is not part of the drawing for the current choices.',
  drawingFailed: 'The drawing could not be shown.',
  minimiseLabel: 'Minimise the product view',
  showLabel: 'Show the product view',
  enlargePicture: 'Enlarge picture',
  enlargeDrawing: 'Enlarge drawing',
  download: 'Download',
  downloadPicture: 'Download picture',
  downloadSvg: 'Download drawing, SVG',
  downloadPng: 'Download drawing, PNG',
  downloadFailed: 'Could not prepare the file right now.',
  close: 'Close',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  zoomReset: 'Reset view',
}

const uk: MediaStrings = {
  product: 'Вигляд виробу',
  picture: 'Зображення',
  pictureFailed: 'Не вдалося показати зображення.',
  views: 'Ракурси',
  drawing: 'Креслення',
  drawingPending: 'Креслення з’явиться, коли конфігурацію буде завершено.',
  drawingIncomplete: 'Дайте відповідь на решту питань, щоб побачити креслення.',
  drawingInvalid: 'Цю комбінацію вибору не можна накреслити. Змініть вибір, щоб побачити креслення.',
  drawingAbsent: 'Цього виду немає на кресленні за поточного вибору.',
  drawingFailed: 'Не вдалося показати креслення.',
  minimiseLabel: 'Згорнути вигляд виробу',
  showLabel: 'Показати вигляд виробу',
  enlargePicture: 'Збільшити зображення',
  enlargeDrawing: 'Збільшити креслення',
  download: 'Завантажити',
  downloadPicture: 'Завантажити зображення',
  downloadSvg: 'Завантажити креслення, SVG',
  downloadPng: 'Завантажити креслення, PNG',
  downloadFailed: 'Не вдалося підготувати файл зараз.',
  close: 'Закрити',
  zoomIn: 'Збільшити масштаб',
  zoomOut: 'Зменшити масштаб',
  zoomReset: 'Скинути масштаб',
}

export const mediaStrings = (lang: Lang): MediaStrings => (lang === 'uk' ? uk : en)
