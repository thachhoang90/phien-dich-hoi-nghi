// Chuyển mẫu âm thanh từ luồng âm thanh sang trang chính.
class ThuAm extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("thu-am", ThuAm);
