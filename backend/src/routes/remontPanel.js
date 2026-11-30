import {db} from '../db/index.js';
import runtime from '../services/remont-panel.cjs';
import {readRemontReceipt} from '../services/remont-ocr.js';
const service=runtime.createPanelService({db,firebaseProject:process.env.REMONT_FIREBASE_PROJECT??'',firebaseApiKey:process.env.REMONT_FIREBASE_API_KEY??'',ocr:readRemontReceipt});
export const moderationRouter=service.moderationRouter;
export default service.router;
