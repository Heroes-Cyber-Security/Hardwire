module ghost_register (
    input  wire       clk,
    input  wire       rst_n,
    input  wire       en,
    input  wire       a,
    input  wire       b,
    output reg  [1:0] q,
    output reg        valid
);
    wire [1:0] next_q;
    wire next_valid;

    state_mix mixer (
        .state(q), .a(a), .b(b), .next_state(next_q), .valid(next_valid)
    );

    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) begin
            q <= 2'b00;
            valid <= 1'b0;
        end else if (en) begin
            q <= next_q;
            valid <= next_valid;
        end else begin
            valid <= 1'b0;
        end
    end
endmodule
