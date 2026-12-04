import { BASICS } from './basics.js?v=35';
import { trainMicroModels } from './intelligence.js?v=35';
self.onmessage = () => {
  try{ self.postMessage({models:trainMicroModels(BASICS)}); }
  catch(error){self.postMessage({error:error.message});}
};
