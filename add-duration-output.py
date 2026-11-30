# Copy the Kokoro model with its per-sound durations exposed as an output named
# "duration", so kokoro-onnx can report word timings.
# Usage: python add-duration-output.py kokoro-v1.0.onnx kokoro-v1.0-timed.onnx   (needs: pip install onnx)
import onnx, sys
from onnx import helper, TensorProto
m = onnx.load(sys.argv[1])
g = m.graph
g.node.append(helper.make_node("Identity", ["/encoder/Cast_output_0"], ["duration"], name="duration_out"))
g.output.append(helper.make_tensor_value_info("duration", TensorProto.INT64, None))
onnx.save(m, sys.argv[2])
