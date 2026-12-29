global.fetch=async()=>{throw Error("NO_EXTERNAL_IO")};
require('node:net').Socket.prototype.connect=function(){throw Error("NO_EXTERNAL_IO")};
