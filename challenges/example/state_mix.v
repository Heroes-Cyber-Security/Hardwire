module state_mix (
    input  wire [1:0] state,
    input  wire       a,
    input  wire       b,
    output wire [1:0] next_state,
    output wire       valid
);
    assign next_state = {state[0] ^ b, state[1] ^ a ^ b};
    assign valid = ~(a ^ b) ^ state[0];
endmodule
