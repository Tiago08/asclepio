import { BASICS } from './basics.js?v=34';
import { trainMicroModels } from './intelligence.js?v=34';
self.onmessage = () => {
  try{ self.postMessage({models:trainMicroModels(BASICS)}); }
  catch(error){self.postMessage({error:error.message});}
};
