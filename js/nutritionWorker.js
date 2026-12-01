import { BASICS } from './basics.js?v=32';
import { trainMicroModels } from './intelligence.js?v=32';
self.onmessage = () => {
  try{ self.postMessage({models:trainMicroModels(BASICS)}); }
  catch(error){self.postMessage({error:error.message});}
};
