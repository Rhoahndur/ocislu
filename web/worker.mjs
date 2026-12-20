import {importJob} from './import.mjs';

self.onmessage = async ({data}) => {
  try {
    const {file,options,binary,issues} = data;
    const job = await importJob(file,options,binary,issues, event => {
      self.postMessage(event, event.buffer ? [event.buffer] : []);
    });
    self.postMessage({type:'ready',job},[job.buffer,job.offsets.buffer]);
  } catch (e) {
    self.postMessage({type:'error', message:e.message});
  }
};
